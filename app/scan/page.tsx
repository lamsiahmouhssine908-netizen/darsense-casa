"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  LocateFixed,
  Loader2,
  Zap,
  Wifi,
  MapPin,
} from "lucide-react";
import {
  AcousticAnalysis,
  azimuthToOrientation,
  NetworkAnalysis,
  SolarAnalysis,
  WallAnalysis,
} from "@/lib/types";
import { getSavedProfile, saveScanAsync } from "@/lib/storage";
import SolarRadar from "@/components/SolarRadar";
import AcousticLab from "@/components/AcousticLab";
import Room360Scanner from "@/components/Room360Scanner";

type GpsStatus = "idle" | "locating" | "locked" | "error";
type StepNum = 1 | 2 | 3 | 4 | 5;

const STEP_LABELS: Record<StepNum, string> = {
  1: "Position GPS",
  2: "Boussole Soleil",
  3: "Acoustique",
  4: "Murs 360°",
  5: "Réseau",
};

export default function ScanPage() {
  const router = useRouter();
  const [step, setStep] = useState<StepNum>(1);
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
  const [solarResult, setSolarResult] = useState<SolarAnalysis | null>(null);

  const [acousticResult, setAcousticResult] = useState<AcousticAnalysis | null>(null);

  const [wallResult, setWallResult] = useState<WallAnalysis | null>(null);

  const [testingNet, setTestingNet] = useState(false);
  const [networkResult, setNetworkResult] = useState<NetworkAnalysis | null>(null);
  const [generating, setGenerating] = useState(false);

  const neighborhoodEditedRef = useRef(false);

  const fetchWeather = useCallback(async (lat: number, lng: number) => {
    try {
      const res = await fetch(
        `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&current=relative_humidity_2m,wind_speed_10m`
      );
      const data = await res.json();
      if (data?.current) {
        setWindKmh(Math.round(data.current.wind_speed_10m ?? 15));
        setOutdoorHumidity(Math.round(data.current.relative_humidity_2m ?? 72));
      }
    } catch {
      // default Casablanca weather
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

  const confirmSolar = () => {
    const info = azimuthToOrientation(azimuth);
    const windPenalty = windKmh > 22 ? 10 : windKmh > 16 ? 5 : 0;
    const humPenalty = outdoorHumidity > 78 ? 8 : 0;
    const score = Math.max(20, Math.min(98, info.baseSolarScore - windPenalty - humPenalty));
    setSolarResult({
      azimuth,
      orientation: info.orientation,
      sunHoursWinter: info.sunHoursWinter,
      windKmh,
      outdoorHumidity,
      solarScore: score,
    });
    setStep(3);
  };

  const runNetworkTest = async () => {
    setTestingNet(true);
    try {
      const t0 = performance.now();
      await fetch("/api/health-match?ping=1", { cache: "no-store" });
      const pingMs = Math.max(12, Math.round(performance.now() - t0));

      const t1 = performance.now();
      const res = await fetch("/api/health-match?payload=1", { cache: "no-store" });
      const text = await res.text();
      const durationSec = Math.max(0.02, (performance.now() - t1) / 1000);
      const downloadMbps = Number(
        Math.min(120, Math.max(2.5, (text.length * 8) / durationSec / 1_000_000)).toFixed(1)
      );

      const conn = (navigator as Navigator & { connection?: { effectiveType?: string } }).connection;
      const effectiveType = conn?.effectiveType?.toUpperCase() || (downloadMbps > 35 ? "5G / 4G+" : "4G");
      const networkScore = Math.max(
        25,
        Math.min(98, Math.round(Math.min(70, downloadMbps * 1.4) + Math.max(0, 30 - pingMs * 0.25)))
      );

      setNetworkResult({ pingMs, downloadMbps, effectiveType, networkScore });
    } catch {
      setNetworkResult({ pingMs: 58, downloadMbps: 18.4, effectiveType: "4G", networkScore: 68 });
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
    const solar = override?.solar || solarResult;
    const acoustic = override?.acoustic || acousticResult;
    const wall = override?.wall || wallResult;
    const network = override?.network || networkResult;
    if (!solar || !acoustic || !wall || !network) return;
    const targetCoords = override?.coords || coords;

    setGenerating(true);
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
      }),
    }).then((r) => r.json());

    const id = `scan-${Date.now()}`;
    await saveScanAsync({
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
      healthMatch: healthRes,
    });
    router.push(`/report?id=${id}`);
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
        moldDetected: true,
        fissuresDetected: false,
        visualSummary:
          "Cloques de peinture et début de moisissure sombre détectés dans l'angle supérieur du mur.",
        wallScore: 31,
      },
      network: { pingMs: 42, downloadMbps: 31.5, effectiveType: "4G+", networkScore: 81 },
    });
  };

  const handleBack = () => {
    if (step > 1) {
      setStep((step - 1) as StepNum);
    } else {
      router.push("/");
    }
  };

  const allSensorsReady = Boolean(solarResult && acousticResult && wallResult && networkResult);

  return (
    <div className="relative min-h-[100dvh] w-full overflow-x-hidden bg-[#0D0F14] sm:flex sm:items-center sm:justify-center sm:px-6 sm:py-10">
      {/* Main Mobile-First Vertical Canvas */}
      <div className="relative mx-auto flex min-h-[100dvh] w-full flex-col bg-[#0D0F14] sm:min-h-[800px] sm:max-w-[430px] sm:rounded-[38px] sm:border sm:border-white/[0.12] sm:bg-[#13161D]/70 sm:shadow-[0_30px_100px_rgba(0,0,0,0.75)]">
        {/* Top Bar: Frosted Back + 5-Step Progress + Frosted Demo */}
        <header className="flex items-center justify-between gap-3 px-5 pt-5">
          <button
            type="button"
            onClick={handleBack}
            aria-label="Retour"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-white/[0.14] bg-white/[0.08] text-white backdrop-blur-xl transition hover:bg-white/[0.14] active:scale-95"
          >
            <ArrowLeft className="h-[18px] w-[18px]" strokeWidth={1.75} />
          </button>

          <div className="flex flex-1 flex-col items-center gap-2">
            <div className="flex w-full max-w-[180px] items-center gap-1.5">
              {([1, 2, 3, 4, 5] as StepNum[]).map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setStep(n)}
                  aria-label={STEP_LABELS[n]}
                  className={`h-1 flex-1 rounded-full transition-all ${
                    n === step
                      ? "bg-white"
                      : n < step
                      ? "bg-white/45"
                      : "bg-white/15"
                  }`}
                />
              ))}
            </div>
            <span className="text-[11px] font-medium tracking-wide text-white/55">
              {step}/5 · {STEP_LABELS[step]}
            </span>
          </div>

          <button
            type="button"
            onClick={runInstantDemo}
            disabled={generating}
            aria-label="Démo Rapide"
            title="Démo Rapide"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-white/[0.14] bg-white/[0.08] text-white backdrop-blur-xl transition hover:bg-white/[0.14] active:scale-95 disabled:opacity-50"
          >
            {generating ? (
              <Loader2 className="h-[18px] w-[18px] animate-spin" strokeWidth={1.75} />
            ) : (
              <Zap className="h-[18px] w-[18px]" strokeWidth={1.75} />
            )}
          </button>
        </header>

        {/* Active Step Centered Body */}
        <div className="flex flex-1 flex-col justify-center px-5 pb-8 pt-6">
          {/* STEP 1: POSITION GPS */}
          {step === 1 && (
            <div key="step-1" className="step-enter flex flex-col gap-6">
              <div className="flex flex-col items-center text-center">
                <div className="flex h-16 w-16 items-center justify-center rounded-full border border-white/[0.12] bg-white/[0.06] text-white backdrop-blur-xl">
                  {gpsStatus === "locating" || resolvingAddress ? (
                    <Loader2 className="h-7 w-7 animate-spin" strokeWidth={1.75} />
                  ) : (
                    <MapPin className="h-7 w-7" strokeWidth={1.75} />
                  )}
                </div>

                <div className="mt-5 text-[40px] font-bold leading-none tracking-[-0.03em] text-white">
                  {gpsStatus === "locked" && gpsAccuracy !== null
                    ? `±${gpsAccuracy} m`
                    : gpsStatus === "locating"
                    ? "..."
                    : "GPS"}
                </div>

                <div className="mt-2.5 inline-flex items-center gap-2 text-xs text-white/60">
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      gpsStatus === "locked"
                        ? "bg-[#10B981]"
                        : gpsStatus === "locating"
                        ? "animate-pulse bg-white/50"
                        : "bg-white/30"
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
              </div>

              {/* Minimal Frosted Inputs */}
              <div className="space-y-2.5">
                <div className="rounded-2xl border border-white/[0.10] bg-white/[0.06] px-4 py-3 backdrop-blur-xl">
                  <label className="block text-[10px] font-medium uppercase tracking-wider text-white/40">
                    Quartier
                  </label>
                  <input
                    type="text"
                    value={neighborhood}
                    onChange={(e) => {
                      neighborhoodEditedRef.current = true;
                      setNeighborhood(e.target.value);
                    }}
                    className="mt-1 w-full bg-transparent text-sm font-medium text-white focus:outline-none"
                  />
                </div>

                <div className="rounded-2xl border border-white/[0.10] bg-white/[0.06] px-4 py-3 backdrop-blur-xl">
                  <label className="block text-[10px] font-medium uppercase tracking-wider text-white/40">
                    Logement
                  </label>
                  <input
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    className="mt-1 w-full bg-transparent text-sm font-medium text-white focus:outline-none"
                  />
                </div>
              </div>

              {gpsError && <p className="text-center text-xs text-white/55">{gpsError}</p>}

              <div className="flex flex-col gap-2.5 pt-2">
                {gpsStatus === "locked" ? (
                  <>
                    <button
                      type="button"
                      onClick={() => setStep(2)}
                      className="flex h-[52px] w-full items-center justify-center rounded-full bg-white px-6 text-[15px] font-semibold text-[#0D0F14] transition hover:bg-white/90 active:scale-[0.99]"
                    >
                      Continuer
                    </button>
                    <button
                      type="button"
                      onClick={() => locateUser(true)}
                      className="flex h-12 w-full items-center justify-center gap-2 rounded-full border border-white/[0.14] bg-white/[0.08] px-5 text-xs font-semibold text-white backdrop-blur-xl transition hover:bg-white/[0.14]"
                    >
                      <LocateFixed className="h-4 w-4" strokeWidth={1.75} />
                      <span>Actualiser ma position</span>
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => locateUser(true)}
                      disabled={gpsStatus === "locating"}
                      className="flex h-[52px] w-full items-center justify-center gap-2 rounded-full bg-white px-6 text-[15px] font-semibold text-[#0D0F14] transition hover:bg-white/90 active:scale-[0.99] disabled:opacity-60"
                    >
                      <LocateFixed className="h-4 w-4" strokeWidth={1.75} />
                      <span>Localiser ma position</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setStep(2)}
                      className="flex h-12 w-full items-center justify-center rounded-full border border-white/[0.14] bg-white/[0.08] px-5 text-xs font-semibold text-white backdrop-blur-xl transition hover:bg-white/[0.14]"
                    >
                      Continuer
                    </button>
                  </>
                )}
              </div>
            </div>
          )}

          {/* STEP 2: BOUSSOLE SOLEIL */}
          {step === 2 && (
            <div key="step-2" className="step-enter flex flex-col gap-6">
              <SolarRadar
                azimuth={azimuth}
                windKmh={windKmh}
                outdoorHumidity={outdoorHumidity}
                onChangeAzimuth={setAzimuth}
              />

              <button
                type="button"
                onClick={confirmSolar}
                className="flex h-[52px] w-full items-center justify-center rounded-full bg-white px-6 text-[15px] font-semibold text-[#0D0F14] transition hover:bg-white/90 active:scale-[0.99]"
              >
                Continuer
              </button>
            </div>
          )}

          {/* STEP 3: ACOUSTIQUE */}
          {step === 3 && (
            <div key="step-3" className="step-enter flex flex-col gap-4">
              <AcousticLab result={acousticResult} onComplete={setAcousticResult} />

              {acousticResult && (
                <button
                  type="button"
                  onClick={() => setStep(4)}
                  className="flex h-[52px] w-full items-center justify-center rounded-full bg-white px-6 text-[15px] font-semibold text-[#0D0F14] transition hover:bg-white/90 active:scale-[0.99]"
                >
                  Continuer
                </button>
              )}
            </div>
          )}

          {/* STEP 4: MURS 360° */}
          {step === 4 && (
            <div key="step-4" className="step-enter flex flex-col gap-4">
              <Room360Scanner result={wallResult} onComplete={setWallResult} />

              {wallResult ? (
                <button
                  type="button"
                  onClick={() => setStep(5)}
                  className="flex h-[52px] w-full items-center justify-center rounded-full bg-white px-6 text-[15px] font-semibold text-[#0D0F14] transition hover:bg-white/90 active:scale-[0.99]"
                >
                  Continuer
                </button>
              ) : (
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
                    });
                    setStep(5);
                  }}
                  className="py-2 text-center text-xs font-medium text-white/45 transition hover:text-white/80"
                >
                  Passer cette étape
                </button>
              )}
            </div>
          )}

          {/* STEP 5: RÉSEAU */}
          {step === 5 && (
            <div key="step-5" className="step-enter flex flex-col gap-6">
              <div className="flex flex-col items-center text-center">
                <div className="flex h-16 w-16 items-center justify-center rounded-full border border-white/[0.12] bg-white/[0.06] text-white backdrop-blur-xl">
                  {testingNet ? (
                    <Loader2 className="h-7 w-7 animate-spin" strokeWidth={1.75} />
                  ) : (
                    <Wifi className="h-7 w-7" strokeWidth={1.75} />
                  )}
                </div>

                <div className="mt-5 text-[44px] font-bold leading-none tracking-[-0.03em] text-white">
                  {networkResult ? `${networkResult.downloadMbps}` : "--"}{" "}
                  <span className="text-xl font-medium text-white/50">Mbps</span>
                </div>

                <p className="mt-2 text-xs text-white/55">
                  {testingNet
                    ? "Mesure 4G/5G en cours..."
                    : networkResult
                    ? `Signal ${networkResult.effectiveType}`
                    : "Débit & latence indoor"}
                </p>
              </div>

              {networkResult && (
                <div className="grid grid-cols-3 pt-1 text-center">
                  <div>
                    <div className="text-lg font-semibold text-white">
                      {networkResult.downloadMbps} Mbps
                    </div>
                    <div className="mt-0.5 text-[11px] text-white/45">Débit</div>
                  </div>
                  <div>
                    <div className="text-lg font-semibold text-white">{networkResult.pingMs} ms</div>
                    <div className="mt-0.5 text-[11px] text-white/45">Latence</div>
                  </div>
                  <div>
                    <div className="text-lg font-semibold text-white">
                      {networkResult.effectiveType}
                    </div>
                    <div className="mt-0.5 text-[11px] text-white/45">Signal</div>
                  </div>
                </div>
              )}

              <div className="flex flex-col gap-2.5 pt-2">
                {networkResult ? (
                  <>
                    <button
                      type="button"
                      onClick={() => finalizeScan()}
                      disabled={generating || !allSensorsReady}
                      className="flex h-[52px] w-full items-center justify-center gap-2 rounded-full bg-white px-6 text-[15px] font-semibold text-[#0D0F14] transition hover:bg-white/90 active:scale-[0.99] disabled:opacity-50"
                    >
                      {generating && <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} />}
                      <span>{generating ? "Génération..." : "Générer le rapport"}</span>
                    </button>
                    <button
                      type="button"
                      onClick={runNetworkTest}
                      disabled={testingNet}
                      className="flex h-12 w-full items-center justify-center gap-2 rounded-full border border-white/[0.14] bg-white/[0.08] px-5 text-xs font-semibold text-white backdrop-blur-xl transition hover:bg-white/[0.14] disabled:opacity-50"
                    >
                      <span>Relancer le test</span>
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={runNetworkTest}
                    disabled={testingNet}
                    className="flex h-[52px] w-full items-center justify-center gap-2 rounded-full bg-white px-6 text-[15px] font-semibold text-[#0D0F14] transition hover:bg-white/90 active:scale-[0.99] disabled:opacity-60"
                  >
                    {testingNet ? (
                      <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} />
                    ) : (
                      <Wifi className="h-4 w-4" strokeWidth={1.75} />
                    )}
                    <span>{testingNet ? "Test en cours..." : "Lancer le test"}</span>
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
