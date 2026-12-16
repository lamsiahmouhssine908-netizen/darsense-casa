"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import { Compass, SlidersHorizontal, AlertTriangle } from "lucide-react";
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

function azimuthToCardinalFr(deg: number): string {
  const normalized = ((deg % 360) + 360) % 360;
  const idx = Math.round(normalized / 45) % 8;
  return CARDINALS_FR[idx];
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
      setSensorError("Aucun capteur d'orientation détecté sur cet appareil.");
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
          setSensorError("Accès à la boussole refusé. Utilisez le curseur manuel ci-dessous.");
        }
      } catch {
        setSensorStatus("denied");
        setSensorError("Autorisation capteurs refusée ou bloquée par Safari.");
      }
      return;
    }

    startCompassListeners(false);
  };

  const normalizedAzimuth = ((Math.round(azimuth) % 360) + 360) % 360;
  const info = azimuthToOrientation(normalizedAzimuth);
  const cardinalLabel = azimuthToCardinalFr(normalizedAzimuth);
  const windPenalty = windKmh > 22 ? 10 : windKmh > 16 ? 5 : 0;
  const humPenalty = outdoorHumidity > 78 ? 8 : 0;
  const liveSolarScore = Math.max(20, Math.min(98, info.baseSolarScore - windPenalty - humPenalty));

  const rad = ((normalizedAzimuth - 90) * Math.PI) / 180;
  const cx = 120;
  const cy = 120;
  const r = 82;
  const x2 = cx + r * Math.cos(rad);
  const y2 = cy + r * Math.sin(rad);

  const beamColor =
    liveSolarScore >= 75 ? "#10b981" : liveSolarScore >= 55 ? "#f59e0b" : "#ef4444";

  const showManualFallback = sensorStatus !== "active";

  return (
    <div className="flex flex-col items-center gap-4 rounded-xl border border-zinc-800 bg-zinc-950 p-4 sm:p-5">
      <div className="flex w-full flex-wrap items-center justify-between gap-2 rounded-lg border border-zinc-800/80 bg-zinc-900/60 px-3 py-2">
        <div className="flex min-w-0 items-center gap-2 font-mono text-[11px]">
          {sensorStatus === "active" ? (
            <>
              <span className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-emerald-400" />
              <span className="text-emerald-300">Capteur actif</span>
            </>
          ) : sensorStatus === "permission_needed" || sensorStatus === "denied" ? (
            <>
              <span className="h-2 w-2 shrink-0 rounded-full bg-amber-400" />
              <span className="text-amber-300">Autoriser l&apos;accès capteurs</span>
            </>
          ) : sensorStatus === "checking" ? (
            <>
              <span className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-zinc-400" />
              <span className="text-zinc-400">Détection boussole...</span>
            </>
          ) : (
            <>
              <SlidersHorizontal className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
              <span className="text-zinc-400">Mode manuel (sans capteur)</span>
            </>
          )}
        </div>

        {sensorStatus !== "active" && (
          <button
            type="button"
            onClick={handleActivateCompass}
            className="flex shrink-0 items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1.5 font-mono text-[11px] font-medium text-emerald-300 transition hover:bg-emerald-500/20"
          >
            <Compass className="h-3.5 w-3.5" />
            <span>Activer la Boussole</span>
          </button>
        )}
      </div>

      {sensorError && (
        <div className="flex w-full items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
          <span>{sensorError}</span>
        </div>
      )}

      <div className="relative">
        <svg width="240" height="240" viewBox="0 0 240 240" className="overflow-visible">
          <circle cx={cx} cy={cy} r="96" fill="none" stroke="#27272a" strokeWidth="1" />
          <circle cx={cx} cy={cy} r="66" fill="none" stroke="#27272a" strokeDasharray="3 3" strokeWidth="1" />
          <circle cx={cx} cy={cy} r="36" fill="none" stroke="#18181b" strokeWidth="1" />

          <line x1={cx} y1="20" x2={cx} y2="220" stroke="#27272a" strokeWidth="1" />
          <line x1="20" y1={cy} x2="220" y2={cy} stroke="#27272a" strokeWidth="1" />

          <path
            d="M 205 88 A 92 92 0 1 1 35 88"
            fill="none"
            stroke="#f59e0b"
            strokeOpacity="0.35"
            strokeWidth="5"
            strokeLinecap="round"
          />

          <path
            d="M 190 165 A 82 82 0 0 1 50 165"
            fill="none"
            stroke="#fbbf24"
            strokeWidth="4"
            strokeLinecap="round"
          />

          <path
            d="M 55 52 A 92 92 0 0 1 185 52"
            fill="none"
            stroke="#ef4444"
            strokeOpacity="0.45"
            strokeWidth="4"
            strokeDasharray="4 4"
          />

          <text x={cx} y="13" textAnchor="middle" className="fill-red-400 font-mono text-[11px] font-bold">
            N (HUMIDITÉ)
          </text>
          <text x={cx} y="236" textAnchor="middle" className="fill-amber-400 font-mono text-[11px] font-bold">
            S (SOLEIL MAX)
          </text>
          <text x="230" y={cy + 4} textAnchor="middle" className="fill-zinc-400 font-mono text-[11px]">
            E
          </text>
          <text x="10" y={cy + 4} textAnchor="middle" className="fill-zinc-400 font-mono text-[11px]">
            O
          </text>

          <line x1={cx} y1={cy} x2={x2} y2={y2} stroke={beamColor} strokeWidth="3" strokeLinecap="round" />
          <circle cx={x2} cy={y2} r="6" fill={beamColor} />
          <circle cx={cx} cy={cy} r="20" fill="#09090b" stroke={beamColor} strokeWidth="2" />
          <text x={cx} y={cy + 4} textAnchor="middle" className="fill-white font-mono text-[11px] font-bold">
            {normalizedAzimuth}°
          </text>
        </svg>
      </div>

      <div className="flex flex-wrap justify-center gap-3 font-mono text-[10px] text-zinc-400">
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-amber-400" /> Arc Soleil Hiver (Casa)
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-red-500" /> Zone Ombre / Moisissure
        </span>
      </div>

      <div className="w-full space-y-2 pt-1">
        <div className="flex flex-wrap items-center justify-between gap-1 font-mono text-[11px]">
          <span className="text-zinc-400">
            Cap : <strong className="text-white">{cardinalLabel}</strong>{" "}
            <span className="text-zinc-500">({normalizedAzimuth}°)</span>
          </span>
          <span className="text-emerald-400">{info.sunHoursWinter}h soleil / jour (hiver)</span>
        </div>

        {showManualFallback && (
          <div className="space-y-1">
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
              className="w-full accent-emerald-500"
            />
            <div className="flex justify-between font-mono text-[10px] text-zinc-500">
              <span>0° N</span>
              <span>90° E</span>
              <span>180° S</span>
              <span>270° O</span>
            </div>
          </div>
        )}
      </div>

      <div className="grid w-full grid-cols-3 gap-2 text-center font-mono text-xs">
        <div className="rounded-lg border border-zinc-800 bg-zinc-900 p-2.5">
          <div className="text-[10px] text-zinc-500">VENT LIVE</div>
          <div className="mt-0.5 font-bold text-white">{windKmh} km/h</div>
        </div>
        <div className="rounded-lg border border-zinc-800 bg-zinc-900 p-2.5">
          <div className="text-[10px] text-zinc-500">HUMIDITÉ EXT.</div>
          <div className={`mt-0.5 font-bold ${outdoorHumidity > 75 ? "text-amber-400" : "text-white"}`}>
            {outdoorHumidity}%
          </div>
        </div>
        <div className="rounded-lg border border-zinc-800 bg-zinc-900 p-2.5">
          <div className="text-[10px] text-zinc-500">SCORE SOLAIRE</div>
          <div className="mt-0.5 font-bold text-emerald-400">{liveSolarScore}/100</div>
        </div>
      </div>
    </div>
  );
}
