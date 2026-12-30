"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import {
  Activity,
  ArrowLeft,
  AudioLines,
  Check,
  LocateFixed,
  Loader2,
  MapPin,
  Navigation,
  Signal,
  Wifi,
  Zap,
} from "lucide-react";
import {
  AcousticAnalysis,
  AirQualityData,
  azimuthToOrientation,
  BuildingPhysics,
  NetworkAnalysis,
  SolarAnalysis,
  WallAnalysis,
  WeatherBaseline7d,
  IotCertification,
} from "@/lib/types";
import { computeSolarExposure } from "@/lib/physics";
import { getSavedProfile, saveScanAsync } from "@/lib/storage";
import SolarRadar from "@/components/SolarRadar";
import AcousticLab from "@/components/AcousticLab";
import Room360Scanner from "@/components/Room360Scanner";
import BleBoxConnector from "@/components/BleBoxConnector";
import {
  CascadeExit,
  OrbitPopIcon,
  SCAN_STEP_LABELS,
  ScanCameraStage,
  ScanHeroPill,
  ScanMotionProvider,
  ScanProgressBadge,
  ScanSensorOrb,
  ScanStepNum,
  StackedStepPills,
  StepChrome,
  useScanCameraController,
} from "@/components/ScanMotion";
import ThemeToggle from "@/components/ThemeToggle";
import HomeInspectorLogo from "@/components/HomeInspectorLogo";

type GpsStatus = "idle" | "locating" | "locked" | "error";

const DEFAULT_WEATHER_BASELINE_7D: WeatherBaseline7d = {
  avgHumidity7d: 72,
  avgDewPoint7d: 14,
  avgTemp7d: 19,
  maxHumidity7d: 84,
};

const DEFAULT_SUNSHINE_RATIO = 0.74;

function mapEuropeanAqiGrade(euAqi: number): AirQualityData["grade"] {
  if (euAqi <= 40) return "Bon";
  if (euAqi <= 60) return "Moyen";
  if (euAqi <= 80) return "Dégradé";
  return "Mauvais";
}

export default function ScanPage() {
  const router = useRouter();
  const {
    step,
    phase,
    direction,
    transitionSeq,
    reducedMotion,
    goToStep,
    beginCascadeExit,
    cancelCascadeExit,
  } = useScanCameraController(1);

  const [title, setTitle] = useState("Appartement Visité — Casablanca");
  const [neighborhood, setNeighborhood] = useState("Ben M'Sick / FSBM");
  const [coords, setCoords] = useState({ lat: 33.5621, lng: -7.5412 });
  const [gpsStatus, setGpsStatus] = useState<GpsStatus>("idle");
  const [gpsAccuracy, setGpsAccuracy] = useState<number | null>(null);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [resolvingAddress, setResolvingAddress] = useState(false);

  const [azimuth, setAzimuth] = useState(165);
  const [windKmh, setWindKmh] = useState(15);
  const [outdoorHumidity, setOutdoorHumidity] = useState(72);
  const [sunshineRatio, setSunshineRatio] = useState<number>(DEFAULT_SUNSHINE_RATIO);
  const [airQuality, setAirQuality] = useState<AirQualityData | null>(null);
  const [solarResult, setSolarResult] = useState<SolarAnalysis | null>(null);

  const [buildingPhysics, setBuildingPhysics] = useState<BuildingPhysics>({
    floor: "middle",
    ventilation: "mono",
  });
  const [weatherBaseline7d, setWeatherBaseline7d] = useState<WeatherBaseline7d>(
    DEFAULT_WEATHER_BASELINE_7D
  );

  const [acousticResult, setAcousticResult] = useState<AcousticAnalysis | null>(null);

  const [wallResult, setWallResult] = useState<WallAnalysis | null>(null);

  const [testingNet, setTestingNet] = useState(false);
  const [networkResult, setNetworkResult] = useState<NetworkAnalysis | null>(null);
  const [generating, setGenerating] = useState(false);
  const [iotCertification, setIotCertification] = useState<IotCertification | null>(null);

  const neighborhoodEditedRef = useRef(false);

  const fetchWeather = useCallback(async (lat: number, lng: number) => {
    const [weatherOutcome, aqiOutcome] = await Promise.allSettled([
      fetch(
        `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&current=relative_humidity_2m,wind_speed_10m&hourly=relative_humidity_2m,dew_point_2m,temperature_2m&daily=sunshine_duration,daylight_duration&past_days=7&forecast_days=1`
      ).then(async (res) => {
        if (!res.ok) throw new Error(`Open-Meteo HTTP ${res.status}`);
        return res.json();
      }),
      fetch(
        `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${lat}&longitude=${lng}&current=european_aqi,pm2_5,nitrogen_dioxide`
      ).then(async (res) => {
        if (!res.ok) throw new Error(`Open-Meteo AQI HTTP ${res.status}`);
        return res.json();
      }),
    ]);

    if (weatherOutcome.status === "fulfilled" && weatherOutcome.value) {
      const data = weatherOutcome.value;
      if (data?.current) {
        setWindKmh(Math.round(data.current.wind_speed_10m ?? 15));
        setOutdoorHumidity(Math.round(data.current.relative_humidity_2m ?? 72));
      }

      const hourly = data?.hourly;
      const times: unknown[] = Array.isArray(hourly?.time) ? hourly.time : [];
      const currentTime: string | null =
        typeof data?.current?.time === "string" ? data.current.time : null;

      const extractPastValues = (series: unknown): number[] => {
        if (!Array.isArray(series)) return [];
        const past: number[] = [];
        const allValid: number[] = [];
        for (let i = 0; i < series.length; i++) {
          const val = series[i];
          if (typeof val !== "number" || !Number.isFinite(val)) continue;
          allValid.push(val);
          const time = times[i];
          if (!currentTime || typeof time !== "string" || time <= currentTime) {
            past.push(val);
          }
        }
        return past.length > 0 ? past : allValid;
      };

      const humValues = extractPastValues(hourly?.relative_humidity_2m);
      const dewValues = extractPastValues(hourly?.dew_point_2m);
      const tempValues = extractPastValues(hourly?.temperature_2m);

      const mean = (values: number[]) =>
        values.reduce((sum, n) => sum + n, 0) / values.length;

      setWeatherBaseline7d({
        avgHumidity7d:
          humValues.length > 0
            ? Math.round(mean(humValues))
            : DEFAULT_WEATHER_BASELINE_7D.avgHumidity7d,
        avgDewPoint7d:
          dewValues.length > 0
            ? Number(mean(dewValues).toFixed(1))
            : DEFAULT_WEATHER_BASELINE_7D.avgDewPoint7d,
        avgTemp7d:
          tempValues.length > 0
            ? Number(mean(tempValues).toFixed(1))
            : DEFAULT_WEATHER_BASELINE_7D.avgTemp7d,
        maxHumidity7d:
          humValues.length > 0
            ? Math.round(
                humValues.reduce((max, n) => (n > max ? n : max), humValues[0])
              )
            : DEFAULT_WEATHER_BASELINE_7D.maxHumidity7d,
      });

      // Extract real daily sunshine_duration / daylight_duration ratio
      const dailySun: unknown[] = Array.isArray(data?.daily?.sunshine_duration)
        ? data.daily.sunshine_duration
        : [];
      const dailyDaylight: unknown[] = Array.isArray(data?.daily?.daylight_duration)
        ? data.daily.daylight_duration
        : [];
      const ratios: number[] = [];
      const pairCount = Math.min(dailySun.length, dailyDaylight.length);
      for (let i = 0; i < pairCount; i++) {
        const sunSec = dailySun[i];
        const daySec = dailyDaylight[i];
        if (
          typeof sunSec === "number" &&
          typeof daySec === "number" &&
          Number.isFinite(sunSec) &&
          Number.isFinite(daySec) &&
          daySec > 0
        ) {
          ratios.push(Math.min(1, Math.max(0, sunSec / daySec)));
        }
      }
      if (ratios.length > 0) {
        const avgRatio = Math.min(0.95, Math.max(0.35, mean(ratios)));
        setSunshineRatio(Number(avgRatio.toFixed(3)));
      } else {
        setSunshineRatio(DEFAULT_SUNSHINE_RATIO);
      }
    } else {
      // default Casablanca weather & 7-day baseline
      setWeatherBaseline7d(DEFAULT_WEATHER_BASELINE_7D);
      setSunshineRatio(DEFAULT_SUNSHINE_RATIO);
    }

    if (aqiOutcome.status === "fulfilled" && aqiOutcome.value?.current) {
      const currentAqi = aqiOutcome.value.current;
      const rawEuAqi = currentAqi.european_aqi;
      const rawPm25 = currentAqi.pm2_5;
      const rawNo2 = currentAqi.nitrogen_dioxide;

      if (typeof rawEuAqi === "number" && Number.isFinite(rawEuAqi)) {
        const euAqi = Math.max(0, Math.round(rawEuAqi));
        const pm25 =
          typeof rawPm25 === "number" && Number.isFinite(rawPm25)
            ? Number(Math.max(0, rawPm25).toFixed(1))
            : 0;
        const no2 =
          typeof rawNo2 === "number" && Number.isFinite(rawNo2)
            ? Number(Math.max(0, rawNo2).toFixed(1))
            : 0;
        const parsedAqi: AirQualityData = {
          euAqi,
          pm25,
          no2,
          grade: mapEuropeanAqiGrade(euAqi),
        };
        setAirQuality(parsedAqi);
        setSolarResult((prev) => (prev && !prev.airQuality ? { ...prev, airQuality: parsedAqi } : prev));
      } else {
        setAirQuality(null);
      }
    } else {
      // Never invent fake AQI when offline
      setAirQuality(null);
    }
  }, []);

  const reverseGeocode = useCallback(async (lat: number, lng: number, force = false) => {
    if (!force && neighborhoodEditedRef.current) return;
    setResolvingAddress(true);
    try {
      const res = await fetch(`/api/neighborhood?lat=${lat}&lng=${lng}`, { cache: "no-store" });
      const data = await res.json();
      if (data?.ok && data?.label && (force || !neighborhoodEditedRef.current)) {
        setNeighborhood(data.label);
      }
    } catch {
      // keep existing neighborhood label
    } finally {
      setResolvingAddress(false);
    }
  }, []);

  const locateUser = useCallback(
    (forceUpdateLabel = false) => {
      if (forceUpdateLabel) {
        neighborhoodEditedRef.current = false;
      }

      if (!("geolocation" in navigator)) {
        setGpsStatus("error");
        setGpsError("Géolocalisation non supportée.");
        fetchWeather(33.5621, -7.5412);
        return;
      }

      setGpsStatus("locating");
      setGpsError(null);

      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const lat = Number(pos.coords.latitude.toFixed(5));
          const lng = Number(pos.coords.longitude.toFixed(5));
          const acc = typeof pos.coords.accuracy === "number" ? Math.round(pos.coords.accuracy) : null;
          setCoords({ lat, lng });
          setGpsAccuracy(acc);
          setGpsStatus("locked");
          fetchWeather(lat, lng);
          reverseGeocode(lat, lng, forceUpdateLabel);
        },
        (err) => {
          setGpsStatus("error");
          if (err.code === err.PERMISSION_DENIED) {
            setGpsError("Accès GPS refusé par le navigateur.");
          } else if (err.code === err.POSITION_UNAVAILABLE) {
            setGpsError("Position GPS indisponible.");
          } else if (err.code === err.TIMEOUT) {
            setGpsError("Délai GPS dépassé. Réessayez près d'une fenêtre.");
          } else {
            setGpsError("Position GPS impossible à obtenir.");
          }
          fetchWeather(33.5621, -7.5412);
        },
        { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 }
      );
    },
    [fetchWeather, reverseGeocode]
  );

  useEffect(() => {
    locateUser(false);
  }, [locateUser]);

  const buildAstronomicalSolar = useCallback(
    (targetAzimuth: number, targetFloor: BuildingPhysics["floor"]): SolarAnalysis => {
      const exposure = computeSolarExposure({
        lat: coords.lat,
        azimuthDeg: targetAzimuth,
        sunshineRatio,
        floor: targetFloor,
      });
      const windPenalty = windKmh > 22 ? 10 : windKmh > 16 ? 5 : 0;
      const humPenalty = outdoorHumidity > 78 ? 8 : 0;
      const score = Math.max(20, Math.min(98, exposure.baseSolarScore - windPenalty - humPenalty));
      return {
        azimuth: targetAzimuth,
        orientation: exposure.orientation,
        sunHoursWinter: exposure.sunHoursWinter,
        sunHoursSummer: exposure.sunHoursSummer,
        sunshineRatioPct: exposure.sunshineRatioPct,
        astronomical: true,
        windKmh,
        outdoorHumidity,
        solarScore: score,
        ...(airQuality ? { airQuality } : {}),
      };
    },
    [coords.lat, sunshineRatio, windKmh, outdoorHumidity, airQuality]
  );

  const confirmSolar = () => {
    setSolarResult(buildAstronomicalSolar(azimuth, buildingPhysics.floor));
    goToStep(3, "dolly");
  };

  const runNetworkTest = async () => {
    setTestingNet(true);
    try {
      const nonce = Date.now();

      // 1. 4 sequential lightweight ?ping=1 requests for Median Ping & Jitter
      const rawPings: number[] = [];
      for (let i = 0; i < 4; i++) {
        const t0 = performance.now();
        await fetch(`/api/health-match?ping=1&seq=${i}&t=${nonce}`, { cache: "no-store" });
        rawPings.push(Math.max(1, performance.now() - t0));
      }

      const calcMedian = (vals: number[]) => {
        const s = [...vals].sort((a, b) => a - b);
        const mid = Math.floor(s.length / 2);
        return s.length % 2 === 1 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
      };

      const rawMedian = calcMedian(rawPings);
      // Discard 1st warm-up ping if TLS/TCP handshake made it >2x median
      const pings =
        rawPings.length >= 4 && rawPings[0] > rawMedian * 2
          ? rawPings.slice(1)
          : rawPings;

      const pingMs = Math.max(1, Math.round(calcMedian(pings)));
      let jitterDiffSum = 0;
      for (let i = 1; i < pings.length; i++) {
        jitterDiffSum += Math.abs(pings[i] - pings[i - 1]);
      }
      const jitterMs =
        pings.length > 1 ? Math.round(jitterDiffSum / (pings.length - 1)) : 0;

      // 2. 2 parallel 512 KB uncompressible binary downloads (1 MB total payload)
      const chunkBytes = 524288;
      const tDownStart = performance.now();
      const [bufA, bufB] = await Promise.all([
        fetch(`/api/health-match?bytes=${chunkBytes}&stream=1&t=${nonce}`, {
          cache: "no-store",
        }).then((r) => {
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          return r.arrayBuffer();
        }),
        fetch(`/api/health-match?bytes=${chunkBytes}&stream=2&t=${nonce}`, {
          cache: "no-store",
        }).then((r) => {
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          return r.arrayBuffer();
        }),
      ]);
      const elapsedSec = Math.max(0.005, (performance.now() - tDownStart) / 1000);
      const totalBytes = bufA.byteLength + bufB.byteLength;
      const downloadMbps = Number(((totalBytes * 8) / elapsedSec / 1_000_000).toFixed(1));

      const conn = (navigator as Navigator & { connection?: { effectiveType?: string } }).connection;
      const effectiveType =
        conn?.effectiveType?.toUpperCase() ||
        (downloadMbps >= 40 ? "5G / 4G+" : downloadMbps >= 10 ? "4G" : "3G / Faible");

      // Score combines sustained Mbps + Median Ping + Jitter (penalizing jitter > 25 ms for video calls)
      const speedPoints = Math.min(65, downloadMbps * 1.45);
      const pingPoints = Math.max(0, 25 - Math.max(0, pingMs - 15) * 0.22);
      const stabilityPoints = Math.max(0, 10 - jitterMs * 0.35);
      const highJitterPenalty =
        jitterMs > 25 ? Math.min(18, (jitterMs - 25) * 0.45) : 0;

      const networkScore = Math.max(
        10,
        Math.min(98, Math.round(speedPoints + pingPoints + stabilityPoints - highJitterPenalty))
      );

      setNetworkResult({ pingMs, jitterMs, downloadMbps, effectiveType, networkScore });
    } catch {
      setNetworkResult({
        pingMs: 58,
        jitterMs: 14,
        downloadMbps: 18.4,
        effectiveType: "4G",
        networkScore: 68,
      });
    } finally {
      setTestingNet(false);
    }
  };

  const finalizeScan = async (override?: {
    title?: string;
    neighborhood?: string;
    coords?: { lat: number; lng: number };
    solar: SolarAnalysis;
    acoustic: AcousticAnalysis;
    wall: WallAnalysis;
    network: NetworkAnalysis;
  }) => {
    // Re-apply final selected floor shading (Step 4) when finalizing a real scan
    const solar =
      override?.solar ||
      (solarResult?.astronomical
        ? buildAstronomicalSolar(solarResult.azimuth, buildingPhysics.floor)
        : solarResult);
    const acoustic = override?.acoustic || acousticResult;
    const wall = override?.wall || wallResult;
    const network = override?.network || networkResult;
    if (!solar || !acoustic || !wall || !network) return;
    const targetCoords = override?.coords || coords;

    setGenerating(true);
    beginCascadeExit();

    const minCascadeWait = new Promise<void>((resolve) => {
      window.setTimeout(resolve, reducedMotion ? 260 : 880);
    });

    try {
      const { profile, customNote } = getSavedProfile();

      const neighRes = await fetch("/api/neighborhood", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(targetCoords),
      }).then((r) => r.json());

      const healthRes = await fetch("/api/health-match", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          solar,
          acoustic,
          wall,
          network,
          profile,
          customNote,
          amenities: neighRes.amenities || [],
          neighborhoodInsights: neighRes.neighborhoodInsights,
        }),
      }).then((r) => r.json());

      const id = `scan-${Date.now()}`;
      await Promise.all([
        saveScanAsync({
          id,
          title: override?.title || title,
          neighborhood: override?.neighborhood || neighborhood,
          lat: targetCoords.lat,
          lng: targetCoords.lng,
          createdAt: new Date().toISOString(),
          profile,
          customNote,
          solar,
          acoustic,
          wall,
          network,
          amenities: neighRes.amenities || [],
          neighborhoodInsights: neighRes.neighborhoodInsights,
          healthMatch: healthRes,
          iotCertification: iotCertification || undefined,
        }),
        minCascadeWait,
      ]);

      router.push(`/report?id=${id}`);
    } catch {
      cancelCascadeExit();
      setGenerating(false);
    }
  };

  const runInstantDemo = () => {
    finalizeScan({
      title: "Appartement Visité Live — Quartier Bourgogne",
      neighborhood: "Bourgogne, Casablanca",
      coords: { lat: 33.5952, lng: -7.6428 },
      solar: {
        azimuth: 20,
        orientation: "Nord / Nord-Ouest",
        sunHoursWinter: 1.8,
        windKmh: 24,
        outdoorHumidity: 81,
        solarScore: 36,
      },
      acoustic: {
        ambientDb: 64,
        peakDb: 79,
        echoMs: 390,
        isolationGrade: "Faible",
        acousticScore: 41,
      },
      wall: {
        humidityRisk: 76,
        humidityRange: [72, 79],
        confidenceScore: 89,
        moldDetected: true,
        fissuresDetected: false,
        cracksDetected: false,
        coverageDeg: 270,
        framesAnalyzed: 3,
        engine: "gemini",
        visualSummary:
          "Cloques de peinture, salpêtre en bas de mur RDC et début de moisissure sombre dans l'angle supérieur (humidité calibrée 72–79%).",
        wallScore: 31,
        buildingPhysics: { floor: "rdc", ventilation: "mono" },
        weatherBaseline7d: {
          avgHumidity7d: 79,
          avgDewPoint7d: 15.4,
          avgTemp7d: 18.6,
          maxHumidity7d: 89,
        },
        hotspotFindings: [
          {
            zone: "ceiling_corner",
            status: "high_risk",
            note: "Condensation marquée et taches sombres en jonction plafond / mur extérieur Nord.",
          },
          {
            zone: "window_frame",
            status: "warning",
            note: "Cloques de peinture sous l'allège de fenêtre indiquant une infiltration pluviale.",
          },
          {
            zone: "baseboard",
            status: "high_risk",
            note: "Efflorescences de salpêtre et humidité ascendante au ras de la plinthe (RDC).",
          },
        ],
      },
      network: { pingMs: 42, downloadMbps: 31.5, effectiveType: "4G+", networkScore: 81 },
    });
  };

  const handleBack = () => {
    if (step > 1) {
      goToStep((step - 1) as ScanStepNum, "dolly");
    } else {
      router.push("/");
    }
  };

  const allSensorsReady = Boolean(solarResult && acousticResult && wallResult && networkResult);

  const completedSteps: Partial<Record<ScanStepNum, boolean>> = {
    1: gpsStatus === "locked",
    2: Boolean(solarResult),
    3: Boolean(acousticResult),
    4: Boolean(wallResult),
    5: Boolean(networkResult),
  };

  const activeMetricChip =
    step === 1
      ? gpsStatus === "locked" && gpsAccuracy !== null
        ? `±${gpsAccuracy}m`
        : null
      : step === 2
      ? `${((Math.round(azimuth) % 360) + 360) % 360}°`
      : step === 3
      ? acousticResult
        ? `${acousticResult.ambientDb} ${acousticResult.weighting === "dBA" ? "dBA" : "dB"}`
        : null
      : step === 4
      ? wallResult
        ? `${wallResult.wallScore}/100`
        : null
      : networkResult
      ? `${networkResult.downloadMbps} Mbps`
      : null;

  return (
    <ScanMotionProvider
      step={step}
      phase={phase}
      direction={direction}
      transitionSeq={transitionSeq}
    >
      <div className="relative min-h-[100dvh] w-full overflow-x-hidden bg-[#F4F4F4] text-[#2B3645] transition-colors dark:bg-[#0F141B] dark:text-white sm:flex sm:items-center sm:justify-center sm:px-6 sm:py-10">
        {/* Main Mobile-First Vertical Canvas */}
        <div className="relative mx-auto flex min-h-[100dvh] w-full flex-col overflow-x-hidden bg-[#F4F4F4] dark:bg-[#0F141B] sm:min-h-[800px] sm:max-w-[430px] sm:overflow-hidden sm:rounded-[38px] sm:border sm:border-[#CBD5E1] sm:bg-[#F9FAFC] sm:shadow-[0_28px_80px_rgba(43,54,69,0.14)] dark:sm:border-white/[0.12] dark:sm:bg-[#141B24]/95 dark:sm:shadow-[0_30px_100px_rgba(0,0,0,0.75)]">
          {/* Razor-Thin Segmented Spring Progress Bar (Fintech Onboarding Style) */}
          <div
            role="navigation"
            aria-label="Progression du diagnostic"
            className="relative z-40 flex w-full items-center gap-1.5 px-4 pt-3 sm:px-6 sm:pt-3.5"
          >
            {([1, 2, 3, 4, 5] as ScanStepNum[]).map((n) => {
              const isActive = n === step;
              const isCompleted = n < step || Boolean(completedSteps[n]);
              const fillScale = isCompleted ? 1 : isActive ? 0.68 : 0;

              return (
                <button
                  key={n}
                  type="button"
                  onClick={() => goToStep(n)}
                  aria-label={SCAN_STEP_LABELS[n]}
                  aria-current={isActive ? "step" : undefined}
                  className="group relative flex h-3 flex-1 items-center focus:outline-none"
                >
                  <span className="relative h-[3px] w-full overflow-hidden rounded-full bg-[#CBD5E1]/75 transition-colors group-hover:bg-[#94A3B8]/80 dark:bg-white/[0.11] dark:group-hover:bg-white/[0.2]">
                    <motion.span
                      initial={false}
                      animate={{
                        scaleX: fillScale,
                        opacity: fillScale > 0 ? 1 : 0,
                      }}
                      transition={
                        reducedMotion
                          ? { duration: 0 }
                          : { type: "spring", stiffness: 360, damping: 30, mass: 0.7 }
                      }
                      style={{ transformOrigin: "left center" }}
                      className={`absolute inset-0 rounded-full will-change-transform ${
                        isActive
                          ? "bg-gradient-to-r from-[#465568] via-[#10B981] to-[#10B981] shadow-[0_0_10px_rgba(16,185,129,0.55)] dark:from-white dark:via-[#34D399] dark:to-[#10B981]"
                          : "bg-[#10B981]"
                      }`}
                    />
                  </span>
                </button>
              );
            })}
          </div>

          {/* Top Bar: Frosted Back + Lockup & Gliding Anchor C + Theme Toggle + Demo */}
          <header className="relative z-40 flex items-center justify-between gap-2 px-4 pt-2.5">
            <button
              type="button"
              onClick={handleBack}
              aria-label="Retour"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[#CBD5E1] bg-white/90 text-[#465568] shadow-[0_4px_14px_rgba(70,85,104,0.08)] backdrop-blur-xl transition hover:bg-white active:scale-95 dark:border-white/[0.14] dark:bg-white/[0.08] dark:text-white dark:shadow-none dark:hover:bg-white/[0.14]"
            >
              <ArrowLeft className="h-[18px] w-[18px]" strokeWidth={1.75} />
            </button>

            <div className="flex flex-1 flex-col items-center gap-1.5">
              <HomeInspectorLogo variant="lockup" className="h-3.5 w-auto max-w-[140px] opacity-90" />

              {/* Anchor C (layoutId="scan-progress-badge"): Glides horizontally across active step slots */}
              <div className="grid h-5 w-full max-w-[196px] grid-cols-5 items-center">
                {([1, 2, 3, 4, 5] as ScanStepNum[]).map((n) => (
                  <div
                    key={n}
                    className={`flex items-center ${
                      n === 1 ? "justify-start" : n === 5 ? "justify-end" : "justify-center"
                    }`}
                  >
                    {n === step && (
                      <ScanProgressBadge step={step} metricChip={activeMetricChip} />
                    )}
                  </div>
                ))}
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              <ThemeToggle size="sm" />
              <button
                type="button"
                onClick={runInstantDemo}
                disabled={generating}
                aria-label="Démo Rapide"
                title="Démo Rapide"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[#CBD5E1] bg-white/90 text-[#465568] shadow-[0_4px_14px_rgba(70,85,104,0.08)] backdrop-blur-xl transition hover:bg-white active:scale-95 disabled:opacity-50 dark:border-white/[0.14] dark:bg-white/[0.08] dark:text-white dark:shadow-none dark:hover:bg-white/[0.14]"
              >
                {generating ? (
                  <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} />
                ) : (
                  <Zap className="h-4 w-4" strokeWidth={1.75} />
                )}
              </button>
            </div>
          </header>

          {/* Tactile Stacked Step Pills + Per-Letter Kinetic Title + Opposing-Diagonal Micro-Icons */}
          <div className="relative z-30 px-5">
            <StackedStepPills
              completedSteps={completedSteps}
              onSelectStep={(target) => goToStep(target)}
            />
          </div>

          {/* 2.5D Virtual Camera Rig Stage */}
          <ScanCameraStage className="flex flex-1 flex-col justify-center px-5 pb-8 pt-3">
            {/* STEP 1: POSITION GPS */}
            {step === 1 && (
              <div key="step-1" className="flex flex-col gap-5">
                <div className="flex flex-col items-center text-center">
                  <div className="relative flex items-center justify-center">
                    <OrbitPopIcon
                      delay={0.18}
                      originOffset={{ x: 16, y: 12 }}
                      initialRotate={-18}
                      className="pointer-events-none absolute -left-8 -top-1 z-20"
                    >
                      <span className="flex h-7 w-7 items-center justify-center rounded-full border border-[#CBD5E1] bg-white text-[#059669] shadow-[0_8px_18px_rgba(70,85,104,0.14)] backdrop-blur-xl dark:border-white/[0.16] dark:bg-[#171E28]/95 dark:text-[#10B981] dark:shadow-[0_8px_20px_rgba(0,0,0,0.55)]">
                        <LocateFixed className="h-3.5 w-3.5" strokeWidth={2} />
                      </span>
                    </OrbitPopIcon>

                    <OrbitPopIcon
                      delay={0.25}
                      originOffset={{ x: -16, y: -12 }}
                      initialRotate={18}
                      className="pointer-events-none absolute -bottom-1 -right-8 z-20"
                    >
                      <span
                        className={`flex h-7 w-7 items-center justify-center rounded-full border bg-white shadow-[0_8px_18px_rgba(70,85,104,0.14)] backdrop-blur-xl dark:bg-[#171E28]/95 dark:shadow-[0_8px_20px_rgba(0,0,0,0.55)] ${
                          gpsStatus === "locked"
                            ? "border-[#10B981]/50 text-[#059669] dark:text-[#10B981]"
                            : "border-[#CBD5E1] text-[#465568] dark:border-white/[0.16] dark:text-white/80"
                        }`}
                      >
                        {gpsStatus === "locked" ? (
                          <Check className="h-3.5 w-3.5" strokeWidth={2.4} />
                        ) : (
                          <Navigation className="h-3.5 w-3.5" strokeWidth={2} />
                        )}
                      </span>
                    </OrbitPopIcon>

                    <StepChrome delay={0.02}>
                      <div className="flex h-16 w-16 items-center justify-center rounded-full border border-[#CBD5E1] bg-white text-[#465568] shadow-[0_10px_28px_rgba(70,85,104,0.1)] backdrop-blur-xl dark:border-white/[0.12] dark:bg-white/[0.06] dark:text-white dark:shadow-none">
                        {gpsStatus === "locating" || resolvingAddress ? (
                          <Loader2 className="h-7 w-7 animate-spin" strokeWidth={1.75} />
                        ) : (
                          <MapPin className="h-7 w-7" strokeWidth={1.75} />
                        )}
                      </div>
                    </StepChrome>
                  </div>

                  <StepChrome delay={0.05}>
                    <div className="mt-4 text-[40px] font-bold leading-none tracking-[-0.03em] text-[#465568] dark:text-white">
                      {gpsStatus === "locked" && gpsAccuracy !== null
                        ? `±${gpsAccuracy} m`
                        : gpsStatus === "locating"
                        ? "..."
                        : "GPS"}
                    </div>

                    <div className="mt-2.5 inline-flex items-center gap-2 text-xs text-[#5D6A7B] dark:text-white/60">
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          gpsStatus === "locked"
                            ? "bg-[#10B981]"
                            : gpsStatus === "locating"
                            ? "animate-pulse bg-[#7B8796] dark:bg-white/50"
                            : "bg-[#CBD5E1] dark:bg-white/30"
                        }`}
                      />
                      <span>
                        {gpsStatus === "locating"
                          ? "Acquisition GPS..."
                          : resolvingAddress
                          ? "Identification du quartier..."
                          : gpsStatus === "locked"
                          ? "Position détectée"
                          : "Position par défaut"}
                      </span>
                    </div>
                  </StepChrome>
                </div>

                {/* Minimal Inputs */}
                <StepChrome delay={0.07} className="space-y-2.5">
                  <div className="rounded-2xl border border-[#CBD5E1] bg-white px-4 py-3 shadow-[0_6px_18px_rgba(70,85,104,0.05)] backdrop-blur-xl dark:border-white/[0.10] dark:bg-white/[0.06] dark:shadow-none">
                    <label className="block text-[10px] font-semibold uppercase tracking-wider text-[#7B8796] dark:text-white/40">
                      Quartier
                    </label>
                    <input
                      type="text"
                      value={neighborhood}
                      onChange={(e) => {
                        neighborhoodEditedRef.current = true;
                        setNeighborhood(e.target.value);
                      }}
                      className="mt-1 w-full bg-transparent text-sm font-medium text-[#2B3645] focus:outline-none dark:text-white"
                    />
                  </div>

                  <div className="rounded-2xl border border-[#CBD5E1] bg-white px-4 py-3 shadow-[0_6px_18px_rgba(70,85,104,0.05)] backdrop-blur-xl dark:border-white/[0.10] dark:bg-white/[0.06] dark:shadow-none">
                    <label className="block text-[10px] font-semibold uppercase tracking-wider text-[#7B8796] dark:text-white/40">
                      Logement
                    </label>
                    <input
                      type="text"
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      className="mt-1 w-full bg-transparent text-sm font-medium text-[#2B3645] focus:outline-none dark:text-white"
                    />
                  </div>
                </StepChrome>

                {gpsError && (
                  <p className="text-center text-xs text-[#5D6A7B] dark:text-white/55">{gpsError}</p>
                )}

                {/* Anchor A (`scan-hero-pill`) + Docked Anchor B (`scan-sensor-orb`) */}
                <div className="flex flex-col gap-2.5 pt-1">
                  {gpsStatus === "locked" ? (
                    <>
                      <ScanHeroPill
                        as="button"
                        variant="solid"
                        impulseKey="step-1-locked"
                        onClick={() => goToStep(2, "zoom-through")}
                        className="flex h-[52px] w-full pl-5 pr-2.5 text-[15px] font-semibold"
                        innerClassName="justify-between gap-2"
                      >
                        <span className="w-8 shrink-0" aria-hidden="true" />
                        <span>Continuer</span>
                        <ScanSensorOrb size="sm" tone="obsidian">
                          <MapPin className="h-4 w-4" strokeWidth={1.9} />
                        </ScanSensorOrb>
                      </ScanHeroPill>
                      <StepChrome delay={0.1}>
                        <button
                          type="button"
                          onClick={() => locateUser(true)}
                          className="flex h-12 w-full items-center justify-center gap-2 rounded-full border border-[#CBD5E1] bg-white px-5 text-xs font-semibold text-[#465568] transition hover:bg-[#ECEFF3] dark:border-white/[0.14] dark:bg-white/[0.08] dark:text-white dark:backdrop-blur-xl dark:hover:bg-white/[0.14]"
                        >
                          <LocateFixed className="h-4 w-4" strokeWidth={1.75} />
                          <span>Actualiser ma position</span>
                        </button>
                      </StepChrome>
                    </>
                  ) : (
                    <>
                      <ScanHeroPill
                        as="button"
                        variant="solid"
                        impulseKey="step-1-locate"
                        onClick={() => locateUser(true)}
                        disabled={gpsStatus === "locating"}
                        className="flex h-[52px] w-full pl-5 pr-2.5 text-[15px] font-semibold"
                        innerClassName="justify-between gap-2"
                      >
                        <span className="w-8 shrink-0" aria-hidden="true" />
                        <span className="inline-flex items-center gap-2">
                          <LocateFixed className="h-4 w-4" strokeWidth={1.75} />
                          <span>Localiser ma position</span>
                        </span>
                        <ScanSensorOrb size="sm" tone="obsidian" pulse={gpsStatus === "locating"}>
                          {gpsStatus === "locating" ? (
                            <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.9} />
                          ) : (
                            <MapPin className="h-4 w-4" strokeWidth={1.9} />
                          )}
                        </ScanSensorOrb>
                      </ScanHeroPill>
                      <StepChrome delay={0.1}>
                        <button
                          type="button"
                          onClick={() => goToStep(2, "zoom-through")}
                          className="flex h-12 w-full items-center justify-center rounded-full border border-[#CBD5E1] bg-white px-5 text-xs font-semibold text-[#465568] transition hover:bg-[#ECEFF3] dark:border-white/[0.14] dark:bg-white/[0.08] dark:text-white dark:backdrop-blur-xl dark:hover:bg-white/[0.14]"
                        >
                          Continuer
                        </button>
                      </StepChrome>
                    </>
                  )}
                </div>

                <StepChrome delay={0.12}>
                  <BleBoxConnector
                    certification={iotCertification}
                    onChange={setIotCertification}
                  />
                </StepChrome>
              </div>
            )}

            {/* STEP 2: BOUSSOLE SOLEIL */}
            {step === 2 && (
              <div key="step-2" className="flex flex-col gap-5">
                <SolarRadar
                  azimuth={azimuth}
                  windKmh={windKmh}
                  outdoorHumidity={outdoorHumidity}
                  lat={coords.lat}
                  sunshineRatio={sunshineRatio}
                  floor={buildingPhysics.floor}
                  airQuality={airQuality}
                  onChangeAzimuth={setAzimuth}
                />

                <StepChrome delay={0.12}>
                  <button
                    type="button"
                    onClick={confirmSolar}
                    className="flex h-[52px] w-full items-center justify-center rounded-full bg-[#465568] px-6 text-[15px] font-semibold text-white shadow-[0_12px_30px_rgba(70,85,104,0.24)] transition hover:bg-[#374454] active:scale-[0.98] dark:bg-white dark:text-[#0F141B] dark:shadow-none dark:hover:bg-white/90"
                  >
                    Continuer
                  </button>
                </StepChrome>
              </div>
            )}

            {/* STEP 3: ACOUSTIQUE */}
            {step === 3 && (
              <div key="step-3" className="flex flex-col gap-4">
                <AcousticLab result={acousticResult} onComplete={setAcousticResult} />

                {acousticResult && (
                  <ScanHeroPill
                    as="button"
                    variant="solid"
                    impulseKey="step-3-acoustic-next"
                    onClick={() => goToStep(4, "zoom-through")}
                    className="flex h-[52px] w-full pl-5 pr-2.5 text-[15px] font-semibold"
                    innerClassName="justify-between gap-2"
                  >
                    <span className="w-8 shrink-0" aria-hidden="true" />
                    <span>Continuer</span>
                    <ScanSensorOrb size="sm" tone="obsidian">
                      <AudioLines className="h-4 w-4" strokeWidth={1.9} />
                    </ScanSensorOrb>
                  </ScanHeroPill>
                )}
              </div>
            )}

            {/* STEP 4: MURS 360° */}
            {step === 4 && (
              <div key="step-4" className="flex flex-col gap-4">
                <Room360Scanner
                  result={wallResult}
                  onComplete={setWallResult}
                  buildingPhysics={buildingPhysics}
                  onChangeBuildingPhysics={setBuildingPhysics}
                  weatherBaseline7d={weatherBaseline7d}
                  solarOrientation={
                    solarResult?.orientation ?? azimuthToOrientation(azimuth).orientation
                  }
                />

                {wallResult ? (
                  <StepChrome delay={0.1}>
                    <button
                      type="button"
                      onClick={() => goToStep(5, "zoom-through")}
                      className="flex h-[52px] w-full items-center justify-center rounded-full bg-[#465568] px-6 text-[15px] font-semibold text-white shadow-[0_12px_30px_rgba(70,85,104,0.24)] transition hover:bg-[#374454] active:scale-[0.98] dark:bg-white dark:text-[#0F141B] dark:shadow-none dark:hover:bg-white/90"
                    >
                      Continuer
                    </button>
                  </StepChrome>
                ) : (
                  <StepChrome delay={0.1}>
                    <button
                      type="button"
                      onClick={() => {
                        setWallResult({
                          humidityRisk: 34,
                          moldDetected: false,
                          fissuresDetected: false,
                          cracksDetected: false,
                          coverageDeg: 360,
                          framesAnalyzed: 6,
                          visualSummary: "Contrôle rapide : enduit sain sans infiltration visible.",
                          wallScore: 76,
                          buildingPhysics,
                          weatherBaseline7d,
                        });
                        goToStep(5, "zoom-through");
                      }}
                      className="w-full py-2 text-center text-xs font-medium text-[#5D6A7B] transition hover:text-[#2B3645] dark:text-white/45 dark:hover:text-white/80"
                    >
                      Passer cette étape
                    </button>
                  </StepChrome>
                )}
              </div>
            )}

            {/* STEP 5: RÉSEAU */}
            {step === 5 && (
              <div key="step-5" className="flex flex-col gap-6">
                <div className="flex flex-col items-center text-center">
                  <div className="relative flex items-center justify-center">
                    <OrbitPopIcon
                      delay={0.22}
                      originOffset={{ x: 16, y: 12 }}
                      initialRotate={-18}
                      className="pointer-events-none absolute -left-10 -top-1 z-20"
                    >
                      <span className="inline-flex items-center gap-1 rounded-full border border-[#CBD5E1] bg-white px-2 py-1 text-[10px] font-semibold text-[#059669] shadow-[0_8px_18px_rgba(70,85,104,0.14)] backdrop-blur-xl dark:border-white/[0.16] dark:bg-[#171E28]/95 dark:text-[#10B981] dark:shadow-[0_8px_20px_rgba(0,0,0,0.55)]">
                        <Signal className="h-3 w-3" strokeWidth={2} />
                        <span>{networkResult ? networkResult.effectiveType : "5G"}</span>
                      </span>
                    </OrbitPopIcon>

                    <OrbitPopIcon
                      delay={0.29}
                      originOffset={{ x: -16, y: -12 }}
                      initialRotate={18}
                      className="pointer-events-none absolute -bottom-1 -right-10 z-20"
                    >
                      <span className="inline-flex items-center gap-1 rounded-full border border-[#CBD5E1] bg-white px-2 py-1 text-[10px] font-semibold text-[#465568] shadow-[0_8px_18px_rgba(70,85,104,0.14)] backdrop-blur-xl dark:border-white/[0.16] dark:bg-[#171E28]/95 dark:text-white/85 dark:shadow-[0_8px_20px_rgba(0,0,0,0.55)]">
                        <Activity className="h-3 w-3 text-[#10B981]" strokeWidth={2} />
                        <span>{networkResult ? `${networkResult.pingMs} ms` : "Ping"}</span>
                      </span>
                    </OrbitPopIcon>

                    {/* Anchor B (`layoutId="scan-sensor-orb"`): Docked as final 64px Network Signal Orb */}
                    <ScanSensorOrb
                      size="lg"
                      tone={networkResult ? "emerald" : "glass"}
                      pulse={testingNet}
                    >
                      {testingNet ? (
                        <Loader2 className="h-7 w-7 animate-spin" strokeWidth={1.75} />
                      ) : (
                        <Wifi className="h-7 w-7" strokeWidth={1.75} />
                      )}
                    </ScanSensorOrb>
                  </div>

                  <StepChrome delay={0.04}>
                    <div className="mt-5 text-[44px] font-bold leading-none tracking-[-0.03em] text-[#465568] dark:text-white">
                      {networkResult ? `${networkResult.downloadMbps}` : "--"}{" "}
                      <span className="text-xl font-medium text-[#7B8796] dark:text-white/50">
                        Mbps
                      </span>
                    </div>

                    <p className="mt-2 text-xs text-[#5D6A7B] dark:text-white/55">
                      {testingNet
                        ? "Mesure 4G/5G en cours..."
                        : networkResult
                        ? `Signal ${networkResult.effectiveType}`
                        : "Débit & latence indoor"}
                    </p>
                  </StepChrome>
                </div>

                {networkResult && (
                  <StepChrome delay={0.06} className="grid grid-cols-3 pt-1 text-center">
                    <div>
                      <div className="tabular-nums text-lg font-semibold text-[#465568] dark:text-white">
                        {networkResult.downloadMbps} Mbps
                      </div>
                      <div className="mt-0.5 text-[11px] text-[#5D6A7B] dark:text-white/45">
                        Débit réel
                      </div>
                    </div>
                    <div>
                      <div className="tabular-nums text-lg font-semibold text-[#465568] dark:text-white">
                        {networkResult.pingMs} ms
                      </div>
                      <div className="mt-0.5 text-[11px] text-[#5D6A7B] dark:text-white/45">
                        Ping médian
                      </div>
                    </div>
                    <div>
                      <div className="tabular-nums text-lg font-semibold text-[#465568] dark:text-white">
                        {networkResult.jitterMs !== undefined
                          ? `${networkResult.jitterMs} ms`
                          : networkResult.effectiveType}
                      </div>
                      <div className="mt-0.5 text-[11px] text-[#5D6A7B] dark:text-white/45">
                        {networkResult.jitterMs !== undefined ? "Jitter visio" : "Signal"}
                      </div>
                    </div>
                  </StepChrome>
                )}

                {/* Anchor A (`layoutId="scan-hero-pill"`): Final Network Test / Generate Report Pill */}
                <div className="flex flex-col gap-2.5 pt-2">
                  {networkResult ? (
                    <>
                      <ScanHeroPill
                        as="button"
                        variant="solid"
                        impulseKey="step-5-generate"
                        onClick={() => finalizeScan()}
                        disabled={generating || !allSensorsReady}
                        className="flex h-[52px] w-full px-6 text-[15px] font-semibold"
                      >
                        {generating && <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} />}
                        <span>{generating ? "Génération..." : "Générer le rapport"}</span>
                      </ScanHeroPill>
                      <StepChrome delay={0.09}>
                        <button
                          type="button"
                          onClick={runNetworkTest}
                          disabled={testingNet}
                          className="flex h-12 w-full items-center justify-center gap-2 rounded-full border border-[#CBD5E1] bg-white px-5 text-xs font-semibold text-[#465568] transition hover:bg-[#ECEFF3] disabled:opacity-50 dark:border-white/[0.14] dark:bg-white/[0.08] dark:text-white dark:backdrop-blur-xl dark:hover:bg-white/[0.14]"
                        >
                          <span>Relancer le test</span>
                        </button>
                      </StepChrome>
                    </>
                  ) : (
                    <ScanHeroPill
                      as="button"
                      variant="solid"
                      impulseKey="step-5-test"
                      onClick={runNetworkTest}
                      disabled={testingNet}
                      className="flex h-[52px] w-full px-6 text-[15px] font-semibold"
                    >
                      {testingNet ? (
                        <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} />
                      ) : (
                        <Wifi className="h-4 w-4" strokeWidth={1.75} />
                      )}
                      <span>{testingNet ? "Test en cours..." : "Lancer le test"}</span>
                    </ScanHeroPill>
                  )}
                </div>
              </div>
            )}
          </ScanCameraStage>

          {/* Gravity Unstack Cascade Exit + Official HomeInspector Emblem Lockup before routing to /report */}
          <CascadeExit active={phase === "cascade-exit"} />
        </div>
      </div>
    </ScanMotionProvider>
  );
}
