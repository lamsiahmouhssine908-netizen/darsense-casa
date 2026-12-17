"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import { Compass } from "lucide-react";
import { azimuthToOrientation } from "@/lib/types";

interface Props {
  azimuth: number;
  windKmh: number;
  outdoorHumidity: number;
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
      toneClass: "border-[#10B981]/30 bg-[#10B981]/10 text-[#10B981]",
    };
  }
  if (cardinal === "Est") {
    return {
      label: "Soleil du matin",
      toneClass: "border-amber-400/30 bg-amber-400/10 text-amber-300",
    };
  }
  if (cardinal === "Ouest") {
    return {
      label: "Soleil d'après-midi",
      toneClass: "border-amber-400/30 bg-amber-400/10 text-amber-300",
    };
  }
  return {
    label: "Faible ensoleillement (façade Nord)",
    toneClass: "border-white/15 bg-white/[0.06] text-white/75",
  };
}

function getScreenOrientationAngle(): number {
  if (typeof window === "undefined") return 0;
  if (typeof window.screen?.orientation?.angle === "number") {
    return window.screen.orientation.angle;
  }
  const legacyAngle = (window as Window & { orientation?: number }).orientation;
  return typeof legacyAngle === "number" ? legacyAngle : 0;
}

export default function SolarRadar({ azimuth, windKmh, outdoorHumidity, onChangeAzimuth }: Props) {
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
  const info = azimuthToOrientation(normalizedAzimuth);
  const cardinalLabel = azimuthToCardinalFr(normalizedAzimuth);
  const exposure = getSolarExposureInfo(cardinalLabel);
  const windPenalty = windKmh > 22 ? 10 : windKmh > 16 ? 5 : 0;
  const humPenalty = outdoorHumidity > 78 ? 8 : 0;
  const liveSolarScore = Math.max(20, Math.min(98, info.baseSolarScore - windPenalty - humPenalty));

  const rad = ((normalizedAzimuth - 90) * Math.PI) / 180;
  const cx = 120;
  const cy = 120;
  const r = 84;
  const x2 = cx + r * Math.cos(rad);
  const y2 = cy + r * Math.sin(rad);

  const beamColor =
    liveSolarScore >= 75 ? "#10B981" : liveSolarScore >= 55 ? "#F59E0B" : "#94A3B8";

  const showManualFallback = sensorStatus !== "active";

  return (
    <div className="flex flex-col items-center gap-5">
      {/* Live Heading Hero */}
      <div className="text-center">
        <div className="text-[44px] font-bold leading-none tracking-[-0.03em] text-white">
          {normalizedAzimuth}°{" "}
          <span className="text-2xl font-medium text-white/65">{cardinalLabel}</span>
        </div>

        <div className="mt-2.5 flex justify-center">
          <span
            className={`inline-flex items-center rounded-full border px-3 py-1 text-[11px] font-medium ${exposure.toneClass}`}
          >
            {exposure.label}
          </span>
        </div>

        <p className="mt-2 text-xs text-white/55">
          Pointez le téléphone vers la fenêtre principale
        </p>

        <div className="mt-1.5 inline-flex items-center gap-2 text-[11px] text-white/45">
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              sensorStatus === "active"
                ? "bg-[#10B981]"
                : sensorStatus === "checking"
                ? "animate-pulse bg-white/50"
                : "bg-white/30"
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
          <span className="text-white/25">•</span>
          <span>Ensoleillement &amp; Orientation</span>
        </div>
      </div>

      {/* Minimalist Radar Dial */}
      <div className="relative flex items-center justify-center rounded-3xl border border-white/[0.10] bg-white/[0.04] p-4 backdrop-blur-xl">
        <svg width="240" height="240" viewBox="0 0 240 240" className="overflow-visible">
          <circle cx={cx} cy={cy} r="96" fill="none" stroke="rgba(255,255,255,0.10)" strokeWidth="1" />
          <circle
            cx={cx}
            cy={cy}
            r="64"
            fill="none"
            stroke="rgba(255,255,255,0.06)"
            strokeDasharray="3 4"
            strokeWidth="1"
          />

          <path
            d="M 190 165 A 82 82 0 0 1 50 165"
            fill="none"
            stroke="#F59E0B"
            strokeOpacity="0.65"
            strokeWidth="3"
            strokeLinecap="round"
          />
          <path
            d="M 55 52 A 92 92 0 0 1 185 52"
            fill="none"
            stroke="#94A3B8"
            strokeOpacity="0.35"
            strokeWidth="2.5"
            strokeDasharray="4 4"
          />

          <text x={cx} y="15" textAnchor="middle" className="fill-white/50 text-[11px] font-semibold">
            N
          </text>
          <text x={cx} y="233" textAnchor="middle" className="fill-white/80 text-[11px] font-semibold">
            S
          </text>
          <text x="229" y={cy + 4} textAnchor="middle" className="fill-white/40 text-[11px] font-medium">
            E
          </text>
          <text x="11" y={cy + 4} textAnchor="middle" className="fill-white/40 text-[11px] font-medium">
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
          <circle cx={x2} cy={y2} r="5.5" fill={beamColor} />
          <circle cx={cx} cy={cy} r="18" fill="#0D0F14" stroke="rgba(255,255,255,0.18)" strokeWidth="1.5" />
          <circle cx={cx} cy={cy} r="3.5" fill="#FFFFFF" />
        </svg>
      </div>

      {/* Compass Permission Button (iOS / inactive) */}
      {sensorStatus !== "active" && (
        <button
          type="button"
          onClick={handleActivateCompass}
          className="flex h-11 w-full items-center justify-center gap-2 rounded-full border border-white/[0.14] bg-white/[0.08] px-5 text-xs font-semibold text-white backdrop-blur-xl transition hover:bg-white/[0.14] active:scale-[0.99]"
        >
          <Compass className="h-4 w-4" strokeWidth={1.75} />
          <span>Activer la Boussole</span>
        </button>
      )}

      {sensorError && <p className="text-center text-xs text-white/55">{sensorError}</p>}

      {/* Manual Fallback Slider */}
      {showManualFallback && (
        <div className="w-full space-y-1.5 px-1">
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
            className="w-full accent-white"
          />
          <div className="flex justify-between text-[11px] text-white/40">
            <span>0° N</span>
            <span>90° E</span>
            <span>180° S</span>
            <span>270° O</span>
          </div>
        </div>
      )}

      {/* 3-Column Borderless Solar Metrics */}
      <div className="grid w-full grid-cols-3 pt-1 text-center">
        <div>
          <div className="text-lg font-semibold text-white">{info.sunHoursWinter}h/j</div>
          <div className="mt-0.5 text-[11px] text-white/45">Soleil hiver</div>
        </div>
        <div>
          <div className="text-lg font-semibold text-white">{windKmh} km/h</div>
          <div className="mt-0.5 text-[11px] text-white/45">Vent</div>
        </div>
        <div>
          <div className="text-lg font-semibold text-white">{liveSolarScore}</div>
          <div className="mt-0.5 text-[11px] text-white/45">Score /100</div>
        </div>
      </div>
    </div>
  );
}
