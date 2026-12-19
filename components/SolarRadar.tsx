"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import { Compass, Sun, Wind } from "lucide-react";
import type { AirQualityData, FloorLevel } from "@/lib/types";
import { computeSolarExposure } from "@/lib/physics";
import { triggerHaptic } from "@/lib/haptics";
import {
  OrbitPopIcon,
  ScanHeroPill,
  ScanSensorOrb,
  StepChrome,
} from "@/components/ScanMotion";

interface Props {
  azimuth: number;
  windKmh: number;
  outdoorHumidity: number;
  lat?: number;
  sunshineRatio?: number;
  floor?: FloorLevel;
  airQuality?: AirQualityData | null;
  onChangeAzimuth: (val: number) => void;
}

type SensorStatus = "checking" | "permission_needed" | "active" | "denied" | "unavailable";

const CARDINALS_FR = [
  "Nord",
  "Nord-Est",
  "Est",
  "Sud-Est",
  "Sud",
  "Sud-Ouest",
  "Ouest",
  "Nord-Ouest",
] as const;

type CardinalFr = (typeof CARDINALS_FR)[number];

function azimuthToCardinalFr(deg: number): CardinalFr {
  const normalized = ((deg % 360) + 360) % 360;
  const idx = Math.round(normalized / 45) % 8;
  return CARDINALS_FR[idx];
}

function getSolarExposureInfo(cardinal: CardinalFr): {
  label: string;
  toneClass: string;
} {
  if (cardinal === "Sud" || cardinal === "Sud-Est" || cardinal === "Sud-Ouest") {
    return {
      label: "Ensoleillement optimal",
      toneClass:
        "!border-[#10B981]/40 !bg-[#10B981]/12 !text-[#059669] dark:!border-[#10B981]/35 dark:!bg-[#10B981]/12 dark:!text-[#10B981]",
    };
  }
  if (cardinal === "Est") {
    return {
      label: "Soleil du matin",
      toneClass:
        "!border-amber-500/40 !bg-amber-500/10 !text-amber-700 dark:!border-amber-400/30 dark:!bg-amber-400/10 dark:!text-amber-300",
    };
  }
  if (cardinal === "Ouest") {
    return {
      label: "Soleil d'après-midi",
      toneClass:
        "!border-amber-500/40 !bg-amber-500/10 !text-amber-700 dark:!border-amber-400/30 dark:!bg-amber-400/10 dark:!text-amber-300",
    };
  }
  return {
    label: "Faible ensoleillement (façade Nord)",
    toneClass:
      "!border-[#CBD5E1] !bg-white !text-[#465568] dark:!border-white/15 dark:!bg-white/[0.06] dark:!text-white/75",
  };
}

function getAqiDotClass(grade: AirQualityData["grade"]): string {
  switch (grade) {
    case "Bon":
      return "bg-[#10B981]";
    case "Moyen":
      return "bg-[#F59E0B]";
    case "Dégradé":
      return "bg-orange-500";
    case "Mauvais":
      return "bg-[#EF4444]";
  }
}

function getScreenOrientationAngle(): number {
  if (typeof window === "undefined") return 0;
  if (typeof window.screen?.orientation?.angle === "number") {
    return window.screen.orientation.angle;
  }
  const legacyAngle = (window as Window & { orientation?: number }).orientation;
  return typeof legacyAngle === "number" ? legacyAngle : 0;
}

export default function SolarRadar({
  azimuth,
  windKmh,
  outdoorHumidity,
  lat,
  sunshineRatio,
  floor,
  airQuality,
  onChangeAzimuth,
}: Props) {
  const [sensorStatus, setSensorStatus] = useState<SensorStatus>("checking");
  const [sensorError, setSensorError] = useState<string | null>(null);

  const smoothedHeadingRef = useRef<number | null>(null);
  const hasAbsoluteRef = useRef(false);
  const receivedEventRef = useRef(false);
  const onChangeRef = useRef(onChangeAzimuth);
  const cleanupListenersRef = useRef<(() => void) | null>(null);
  const fallbackTimerRef = useRef<number | null>(null);

  useEffect(() => {
    onChangeRef.current = onChangeAzimuth;
  }, [onChangeAzimuth]);

  const applySmoothedHeading = useCallback((rawHeading: number) => {
    const normalizedRaw = ((rawHeading % 360) + 360) % 360;
    const alphaFactor = 0.22;

    if (smoothedHeadingRef.current === null) {
      smoothedHeadingRef.current = normalizedRaw;
    } else {
      const delta = ((normalizedRaw - smoothedHeadingRef.current + 540) % 360) - 180;
      smoothedHeadingRef.current = (smoothedHeadingRef.current + delta * alphaFactor + 360) % 360;
    }

    const rounded = Math.round(smoothedHeadingRef.current) % 360;
    onChangeRef.current(rounded);
  }, []);

  const stopListeners = useCallback(() => {
    if (fallbackTimerRef.current !== null) {
      window.clearTimeout(fallbackTimerRef.current);
      fallbackTimerRef.current = null;
    }
    if (cleanupListenersRef.current) {
      cleanupListenersRef.current();
      cleanupListenersRef.current = null;
    }
  }, []);

  const startCompassListeners = useCallback(
    (allowRelativeFallback: boolean) => {
      stopListeners();
      hasAbsoluteRef.current = false;
      receivedEventRef.current = false;

      const handleAbsolute = (e: Event) => {
        const event = e as DeviceOrientationEvent;
        if (typeof event.alpha !== "number" || !Number.isFinite(event.alpha)) return;
        hasAbsoluteRef.current = true;
        receivedEventRef.current = true;
        const screenAngle = getScreenOrientationAngle();
        const heading = (360 - event.alpha + screenAngle + 360) % 360;
        setSensorStatus("active");
        setSensorError(null);
        applySmoothedHeading(heading);
      };

      const handleOrientation = (e: DeviceOrientationEvent) => {
        if (hasAbsoluteRef.current) return;

        const wk = (e as DeviceOrientationEvent & { webkitCompassHeading?: number }).webkitCompassHeading;
        const screenAngle = getScreenOrientationAngle();

        if (typeof wk === "number" && Number.isFinite(wk)) {
          receivedEventRef.current = true;
          const heading = (wk + screenAngle + 360) % 360;
          setSensorStatus("active");
          setSensorError(null);
          applySmoothedHeading(heading);
          return;
        }

        if (typeof e.alpha === "number" && Number.isFinite(e.alpha)) {
          if (e.absolute === true || allowRelativeFallback) {
            receivedEventRef.current = true;
            const heading = (360 - e.alpha + screenAngle + 360) % 360;
            setSensorStatus("active");
            setSensorError(null);
            applySmoothedHeading(heading);
          }
        }
      };

      window.addEventListener("deviceorientationabsolute", handleAbsolute, true);
      window.addEventListener("deviceorientation", handleOrientation, true);

      cleanupListenersRef.current = () => {
        window.removeEventListener("deviceorientationabsolute", handleAbsolute, true);
        window.removeEventListener("deviceorientation", handleOrientation, true);
      };

      fallbackTimerRef.current = window.setTimeout(() => {
        if (!receivedEventRef.current) {
          setSensorStatus("unavailable");
        }
      }, 1500);
    },
    [applySmoothedHeading, stopListeners]
  );

  useEffect(() => {
    if (typeof window === "undefined" || typeof DeviceOrientationEvent === "undefined") {
      setSensorStatus("unavailable");
      return;
    }

    const DOE = DeviceOrientationEvent as unknown as {
      requestPermission?: () => Promise<"granted" | "denied">;
    };

    if (typeof DOE.requestPermission === "function") {
      setSensorStatus("permission_needed");
    } else {
      startCompassListeners(false);
    }

    return () => {
      stopListeners();
    };
  }, [startCompassListeners, stopListeners]);

  const handleActivateCompass = async () => {
    setSensorError(null);
    if (typeof window === "undefined" || typeof DeviceOrientationEvent === "undefined") {
      setSensorStatus("unavailable");
      setSensorError("Capteur indisponible. Ajustez manuellement.");
      return;
    }

    const DOE = DeviceOrientationEvent as unknown as {
      requestPermission?: () => Promise<"granted" | "denied">;
    };

    if (typeof DOE.requestPermission === "function") {
      try {
        const perm = await DOE.requestPermission();
        if (perm === "granted") {
          startCompassListeners(true);
        } else {
          setSensorStatus("denied");
          setSensorError("Accès refusé. Ajustez le curseur.");
        }
      } catch {
        setSensorStatus("denied");
        setSensorError("Autorisation bloquée par le navigateur.");
      }
      return;
    }

    startCompassListeners(false);
  };

  const normalizedAzimuth = ((Math.round(azimuth) % 360) + 360) % 360;
  const isInOptimalSouth = normalizedAzimuth >= 135 && normalizedAzimuth <= 225;
  const wasInSouthZoneRef = useRef<boolean>(isInOptimalSouth);

  useEffect(() => {
    if (isInOptimalSouth && !wasInSouthZoneRef.current) {
      triggerHaptic("tap");
    }
    wasInSouthZoneRef.current = isInOptimalSouth;
  }, [isInOptimalSouth]);

  const solarExposure = computeSolarExposure({
    lat: lat ?? 33.57,
    azimuthDeg: normalizedAzimuth,
    sunshineRatio,
    floor,
  });
  const cardinalLabel = azimuthToCardinalFr(normalizedAzimuth);
  const exposure = getSolarExposureInfo(cardinalLabel);
  const windPenalty = windKmh > 22 ? 10 : windKmh > 16 ? 5 : 0;
  const humPenalty = outdoorHumidity > 78 ? 8 : 0;
  const liveSolarScore = Math.max(
    20,
    Math.min(98, solarExposure.baseSolarScore - windPenalty - humPenalty)
  );

  const rad = ((normalizedAzimuth - 90) * Math.PI) / 180;
  const cx = 120;
  const cy = 120;
  const r = 84;
  const x2 = cx + r * Math.cos(rad);
  const y2 = cy + r * Math.sin(rad);

  // Subtle 44° radial glow cone oriented toward the live azimuth angle
  const coneHalfRad = (22 * Math.PI) / 180;
  const coneR = 95;
  const coneStartRad = rad - coneHalfRad;
  const coneEndRad = rad + coneHalfRad;
  const coneX1 = cx + coneR * Math.cos(coneStartRad);
  const coneY1 = cy + coneR * Math.sin(coneStartRad);
  const coneX2 = cx + coneR * Math.cos(coneEndRad);
  const coneY2 = cy + coneR * Math.sin(coneEndRad);
  const conePath = `M ${cx} ${cy} L ${coneX1.toFixed(1)} ${coneY1.toFixed(1)} A ${coneR} ${coneR} 0 0 1 ${coneX2.toFixed(1)} ${coneY2.toFixed(1)} Z`;

  const beamColor =
    liveSolarScore >= 75 ? "#10B981" : liveSolarScore >= 55 ? "#F59E0B" : "#94A3B8";

  const showManualFallback = sensorStatus !== "active";

  return (
    <div className="flex flex-col items-center gap-4">
      {/* Live Heading Hero + Shared Hero Control Pill */}
      <div className="flex w-full flex-col items-center text-center">
        <StepChrome delay={0.03}>
          <div className="tabular-nums text-[42px] font-bold leading-none tracking-[-0.03em] text-[#465568] dark:text-white">
            {normalizedAzimuth}°{" "}
            <span className="text-2xl font-medium text-[#5D6A7B] dark:text-white/65">
              {cardinalLabel}
            </span>
          </div>
        </StepChrome>

        {/* Anchor A (layoutId="scan-hero-pill"): Morphed from Step 1 CTA into Solar Exposure Control Bar */}
        <div className="mt-2.5 flex justify-center">
          <ScanHeroPill
            as="div"
            variant="glass"
            impulseKey="step-2-solar"
            className={`inline-flex h-9 px-4 text-[11px] font-medium ${exposure.toneClass}`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                sensorStatus === "active"
                  ? "bg-[#10B981]"
                  : sensorStatus === "checking"
                  ? "animate-pulse bg-[#7B8796] dark:bg-white/50"
                  : "bg-amber-500 dark:bg-amber-300"
              }`}
            />
            <span>{exposure.label}</span>
          </ScanHeroPill>
        </div>

        <StepChrome delay={0.07}>
          <p className="mt-2 text-xs text-[#5D6A7B] dark:text-white/55">
            Pointez le téléphone vers la fenêtre principale
          </p>

          <div className="mt-1 inline-flex items-center gap-2 text-[11px] text-[#7B8796] dark:text-white/45">
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                sensorStatus === "active"
                  ? "bg-[#10B981]"
                  : sensorStatus === "checking"
                  ? "animate-pulse bg-[#7B8796] dark:bg-white/50"
                  : "bg-[#CBD5E1] dark:bg-white/30"
              }`}
            />
            <span>
              {sensorStatus === "active"
                ? "Boussole active"
                : sensorStatus === "checking"
                ? "Détection..."
                : sensorStatus === "permission_needed"
                ? "Boussole en attente"
                : "Mode manuel"}
            </span>
            <span className="text-[#CBD5E1] dark:text-white/25">•</span>
            <span>Ensoleillement &amp; Orientation</span>
          </div>
        </StepChrome>
      </div>

      {/* Minimalist Radar Dial with Detached & Docked Center Sensor Orb + Satellite Micro-Badges */}
      <div className="relative flex items-center justify-center rounded-3xl border border-[#CBD5E1] bg-white p-3.5 shadow-[0_10px_28px_rgba(70,85,104,0.08)] backdrop-blur-xl dark:border-white/[0.10] dark:bg-white/[0.04] dark:shadow-none">
        {/* Orbiting Satellite #1: Winter sun hours */}
        <OrbitPopIcon
          delay={0.23}
          originOffset={{ x: 18, y: 14 }}
          initialRotate={-18}
          className="pointer-events-none absolute -left-2.5 -top-2.5 z-20"
        >
          <span className="tabular-nums inline-flex items-center gap-1 rounded-full border border-[#CBD5E1] bg-white px-2.5 py-1 text-[10px] font-semibold text-amber-600 shadow-[0_8px_18px_rgba(70,85,104,0.14)] backdrop-blur-xl dark:border-white/[0.16] dark:bg-[#171E28]/95 dark:text-amber-300 dark:shadow-[0_8px_20px_rgba(0,0,0,0.55)]">
            <Sun className="h-3 w-3" strokeWidth={2} />
            <span>{solarExposure.sunHoursWinter}h/j</span>
          </span>
        </OrbitPopIcon>

        {/* Orbiting Satellite #2: Wind telemetry */}
        <OrbitPopIcon
          delay={0.29}
          originOffset={{ x: -18, y: -14 }}
          initialRotate={18}
          className="pointer-events-none absolute -bottom-2.5 -right-2.5 z-20"
        >
          <span className="inline-flex items-center gap-1 rounded-full border border-[#CBD5E1] bg-white px-2.5 py-1 text-[10px] font-semibold text-[#465568] shadow-[0_8px_18px_rgba(70,85,104,0.14)] backdrop-blur-xl dark:border-white/[0.16] dark:bg-[#171E28]/95 dark:text-white/85 dark:shadow-[0_8px_20px_rgba(0,0,0,0.55)]">
            <Wind className="h-3 w-3 text-[#10B981]" strokeWidth={2} />
            <span>{windKmh} km/h</span>
          </span>
        </OrbitPopIcon>

        <svg width="224" height="224" viewBox="0 0 240 240" className="overflow-visible">
          <defs>
            <radialGradient id="solar-cone-glow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor={beamColor} stopOpacity="0.34" />
              <stop offset="68%" stopColor={beamColor} stopOpacity="0.14" />
              <stop offset="100%" stopColor={beamColor} stopOpacity="0" />
            </radialGradient>
          </defs>

          <circle
            cx={cx}
            cy={cy}
            r="96"
            fill="none"
            className="stroke-[#CBD5E1] dark:stroke-white/12"
            strokeWidth="1"
          />
          <circle
            cx={cx}
            cy={cy}
            r="64"
            fill="none"
            className="stroke-[#E4E7EC] dark:stroke-white/[0.08]"
            strokeDasharray="3 4"
            strokeWidth="1"
          />

          {/* Subtle Radial Glow Cone Oriented Toward Live Azimuth */}
          <path d={conePath} fill="url(#solar-cone-glow)" />

          <path
            d="M 190 165 A 82 82 0 0 1 50 165"
            fill="none"
            stroke="#F59E0B"
            strokeOpacity="0.72"
            strokeWidth="3"
            strokeLinecap="round"
          />
          <path
            d="M 55 52 A 92 92 0 0 1 185 52"
            fill="none"
            stroke="#94A3B8"
            strokeOpacity="0.45"
            strokeWidth="2.5"
            strokeDasharray="4 4"
          />

          <text
            x={cx}
            y="15"
            textAnchor="middle"
            className="fill-[#5D6A7B] text-[11px] font-semibold dark:fill-white/50"
          >
            N
          </text>
          <text
            x={cx}
            y="233"
            textAnchor="middle"
            className="fill-[#465568] text-[11px] font-bold dark:fill-white/80"
          >
            S
          </text>
          <text
            x="229"
            y={cy + 4}
            textAnchor="middle"
            className="fill-[#7B8796] text-[11px] font-medium dark:fill-white/40"
          >
            E
          </text>
          <text
            x="11"
            y={cy + 4}
            textAnchor="middle"
            className="fill-[#7B8796] text-[11px] font-medium dark:fill-white/40"
          >
            O
          </text>

          <line
            x1={cx}
            y1={cy}
            x2={x2}
            y2={y2}
            stroke={beamColor}
            strokeWidth="2.5"
            strokeLinecap="round"
          />
          <circle cx={x2} cy={y2} r="10.5" fill={beamColor} fillOpacity="0.2" />
          <circle cx={x2} cy={y2} r="5.5" fill={beamColor} />
          <circle
            cx={cx}
            cy={cy}
            r="22"
            className="fill-[#F9FAFC] stroke-[#CBD5E1] dark:fill-[#0F141B] dark:stroke-white/18"
            strokeWidth="1.5"
          />
        </svg>

        {/* Anchor B (layoutId="scan-sensor-orb"): Detached from Step 1 pill and docked at radar hub */}
        <div className="pointer-events-none absolute left-1/2 top-1/2 z-10 -translate-x-1/2 -translate-y-1/2">
          <ScanSensorOrb
            size="md"
            tone={sensorStatus === "active" ? "emerald" : "glass"}
            pulse={sensorStatus === "active"}
          >
            <Compass className="h-5 w-5" strokeWidth={1.85} />
          </ScanSensorOrb>
        </div>
      </div>

      {/* Compass Permission Button (iOS / inactive) */}
      {sensorStatus !== "active" && (
        <StepChrome delay={0.08} className="w-full">
          <button
            type="button"
            onClick={handleActivateCompass}
            className="flex h-11 w-full items-center justify-center gap-2 rounded-full border border-[#CBD5E1] bg-white px-5 text-xs font-semibold text-[#465568] shadow-sm transition hover:bg-[#ECEFF3] active:scale-[0.99] dark:border-white/[0.14] dark:bg-white/[0.08] dark:text-white dark:shadow-none dark:backdrop-blur-xl dark:hover:bg-white/[0.14]"
          >
            <Compass className="h-4 w-4" strokeWidth={1.75} />
            <span>Activer la Boussole</span>
          </button>
        </StepChrome>
      )}

      {sensorError && (
        <p className="text-center text-xs text-[#5D6A7B] dark:text-white/55">{sensorError}</p>
      )}

      {/* Manual Fallback Slider */}
      {showManualFallback && (
        <StepChrome delay={0.1} className="w-full space-y-1.5 px-1">
          <input
            type="range"
            min={0}
            max={359}
            value={normalizedAzimuth}
            onChange={(e) => {
              const val = Number(e.target.value);
              smoothedHeadingRef.current = val;
              onChangeAzimuth(val);
            }}
            aria-label="Orientation manuelle en degrés"
            className="w-full accent-[#465568] dark:accent-white"
          />
          <div className="flex justify-between text-[11px] text-[#7B8796] dark:text-white/40">
            <span>0° N</span>
            <span>90° E</span>
            <span>180° S</span>
            <span>270° O</span>
          </div>
        </StepChrome>
      )}

      {/* Subtle Astronomical Summer & Live AQI Chips */}
      <StepChrome
        delay={0.105}
        className="flex flex-wrap items-center justify-center gap-1.5"
      >
        <span className="tabular-nums inline-flex items-center gap-1.5 rounded-full border border-[#CBD5E1] bg-white px-2.5 py-1 text-[11px] font-medium text-[#465568] shadow-[0_2px_8px_rgba(70,85,104,0.06)] dark:border-white/[0.12] dark:bg-white/[0.06] dark:text-slate-200 dark:shadow-none">
          <Sun className="h-3 w-3 text-amber-500 dark:text-amber-300" strokeWidth={2} />
          <span>Été {solarExposure.sunHoursSummer}h/j</span>
        </span>
        {airQuality && (
          <span
            title={`PM2.5 ${airQuality.pm25} µg/m³ · NO₂ ${airQuality.no2} µg/m³`}
            className="tabular-nums inline-flex items-center gap-1.5 rounded-full border border-[#CBD5E1] bg-white px-2.5 py-1 text-[11px] font-medium text-[#465568] shadow-[0_2px_8px_rgba(70,85,104,0.06)] dark:border-white/[0.12] dark:bg-white/[0.06] dark:text-slate-200 dark:shadow-none"
          >
            <span className={`h-1.5 w-1.5 rounded-full ${getAqiDotClass(airQuality.grade)}`} />
            <span>
              AQI {airQuality.euAqi} · {airQuality.grade}
            </span>
          </span>
        )}
      </StepChrome>

      {/* 3-Column Borderless Solar Metrics */}
      <StepChrome delay={0.11} className="grid w-full grid-cols-3 pt-0.5 text-center">
        <div>
          <div className="tabular-nums text-lg font-semibold text-[#465568] dark:text-white">
            {solarExposure.sunHoursWinter}h/j
          </div>
          <div className="mt-0.5 text-[11px] text-[#5D6A7B] dark:text-white/45">
            Direct hiver
          </div>
        </div>
        <div>
          <div className="tabular-nums text-lg font-semibold text-[#465568] dark:text-white">
            {windKmh} km/h
          </div>
          <div className="mt-0.5 text-[11px] text-[#5D6A7B] dark:text-white/45">Vent</div>
        </div>
        <div>
          <div className="tabular-nums text-lg font-semibold text-[#465568] dark:text-white">
            {liveSolarScore}
          </div>
          <div className="mt-0.5 text-[11px] text-[#5D6A7B] dark:text-white/45">Score /100</div>
        </div>
      </StepChrome>
    </div>
  );
}
