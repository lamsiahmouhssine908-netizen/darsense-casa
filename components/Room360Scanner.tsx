"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import {
  Camera,
  Video,
  Loader2,
  RotateCw,
  CheckCircle2,
  AlertTriangle,
  X,
  RefreshCw,
} from "lucide-react";
import { WallAnalysis } from "@/lib/types";

interface Props {
  result: WallAnalysis | null;
  onComplete: (res: WallAnalysis) => void;
}

interface CapturedFrame {
  sector: number;
  angleDeg: number;
  base64: string;
  previewUrl: string;
  metrics: {
    avgLuma: number;
    darkPatchRatio: number;
    stainRatio: number;
    edgeContrast: number;
  };
}

const TOTAL_SECTORS = 6;
const FALLBACK_SWEEP_MS = 9000;

function computeCanvasMetrics(ctx: CanvasRenderingContext2D, width: number, height: number) {
  const sampleW = Math.min(width, 160);
  const sampleH = Math.max(1, Math.round((height / width) * sampleW));
  const data = ctx.getImageData(0, 0, width, height).data;
  const strideX = Math.max(1, Math.floor(width / sampleW));
  const strideY = Math.max(1, Math.floor(height / sampleH));

  let lumaSum = 0;
  let darkCount = 0;
  let stainCount = 0;
  let edgeSum = 0;
  let count = 0;

  for (let y = 0; y < height; y += strideY) {
    let prevLuma = -1;
    for (let x = 0; x < width; x += strideX) {
      const idx = (y * width + x) * 4;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      const luma = 0.299 * r + 0.587 * g + 0.114 * b;
      lumaSum += luma;
      count++;

      if (luma < 58 && Math.abs(r - b) < 28) darkCount++;
      if (luma >= 75 && luma <= 175 && r > b + 14 && g > b + 6) stainCount++;
      if (prevLuma >= 0) edgeSum += Math.abs(luma - prevLuma);
      prevLuma = luma;
    }
  }

  const safeCount = Math.max(1, count);
  return {
    avgLuma: Math.round(lumaSum / safeCount),
    darkPatchRatio: Number((darkCount / safeCount).toFixed(3)),
    stainRatio: Number((stainCount / safeCount).toFixed(3)),
    edgeContrast: Number(Math.min(1, edgeSum / (safeCount * 42)).toFixed(3)),
  };
}

function captureVideoFrame(video: HTMLVideoElement, sector: number): CapturedFrame | null {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (!vw || !vh) return null;

  const scale = Math.min(1, 640 / vw);
  const width = Math.max(1, Math.round(vw * scale));
  const height = Math.max(1, Math.round(vh * scale));

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;

  ctx.drawImage(video, 0, 0, width, height);
  const metrics = computeCanvasMetrics(ctx, width, height);
  const previewUrl = canvas.toDataURL("image/jpeg", 0.72);
  const base64 = previewUrl.split(",")[1] || "";

  return {
    sector,
    angleDeg: sector * 60,
    base64,
    previewUrl,
    metrics,
  };
}

export default function Room360Scanner({ result, onComplete }: Props) {
  const [mode, setMode] = useState<"idle" | "camera" | "extracting" | "analyzing" | "done">("idle");
  const [progress, setProgress] = useState(0);
  const [capturedFrames, setCapturedFrames] = useState<CapturedFrame[]>([]);
  const [trackingSource, setTrackingSource] = useState<"gyro" | "timer">("timer");
  const [error, setError] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const orientationCleanupRef = useRef<(() => void) | null>(null);

  const accumulatedYawRef = useRef(0);
  const lastYawRef = useRef<number | null>(null);
  const gyroActiveRef = useRef(false);
  const sweepStartRef = useRef(0);
  const capturedRef = useRef<CapturedFrame[]>([]);
  const finishingRef = useRef(false);

  const stopCameraResources = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (orientationCleanupRef.current) {
      orientationCleanupRef.current();
      orientationCleanupRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      stopCameraResources();
    };
  }, [stopCameraResources]);

  const analyzeCapturedFrames = useCallback(
    async (frames: CapturedFrame[]) => {
      setMode("analyzing");
      setError(null);
      try {
        const res = await fetch("/api/analyze-wall", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            frames: frames.map((f) => f.base64),
            frameMetrics: frames.map((f) => f.metrics),
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data?.error || "Échec analyse 360°");

        const cracks = Boolean(data.cracksDetected ?? data.fissuresDetected);
        onComplete({
          humidityRisk: data.humidityRisk ?? 45,
          moldDetected: Boolean(data.moldDetected),
          fissuresDetected: cracks,
          cracksDetected: cracks,
          visualSummary: data.visualSummary || "Balayage 360° analysé.",
          wallScore: data.wallScore ?? 65,
          coverageDeg: data.coverageDeg ?? 360,
          framesAnalyzed: data.framesAnalyzed ?? frames.length,
          observations: Array.isArray(data.observations) ? data.observations : undefined,
          engine: data.engine === "gemini" ? "gemini" : "oms-fallback",
        });
        setMode("done");
      } catch {
        setError("Erreur lors de l'analyse 360°. Veuillez réessayer.");
        setMode("idle");
      }
    },
    [onComplete]
  );

  const startLive360Scan = async () => {
    setError(null);
    finishingRef.current = false;
    accumulatedYawRef.current = 0;
    lastYawRef.current = null;
    gyroActiveRef.current = false;
    capturedRef.current = [];
    setCapturedFrames([]);
    setProgress(0);
    setTrackingSource("timer");

    if (typeof window !== "undefined" && typeof DeviceOrientationEvent !== "undefined") {
      const DOE = DeviceOrientationEvent as unknown as {
        requestPermission?: () => Promise<"granted" | "denied">;
      };
      if (typeof DOE.requestPermission === "function") {
        try {
          await DOE.requestPermission();
        } catch {
          // Guided timer fallback handles sweep cleanly
        }
      }
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      setError("Caméra non disponible sur ce navigateur. Utilisez l'option vidéo 360° ci-dessous.");
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: "environment" },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      });

      streamRef.current = stream;
      setMode("camera");

      const handleYaw = (e: Event) => {
        const oe = e as DeviceOrientationEvent & { webkitCompassHeading?: number };
        const raw =
          typeof oe.webkitCompassHeading === "number" && Number.isFinite(oe.webkitCompassHeading)
            ? oe.webkitCompassHeading
            : typeof oe.alpha === "number" && Number.isFinite(oe.alpha)
            ? (360 - oe.alpha) % 360
            : null;
        if (raw === null) return;

        if (lastYawRef.current !== null) {
          const delta = Math.abs(((raw - lastYawRef.current + 540) % 360) - 180);
          if (delta > 0.6 && delta < 45) {
            accumulatedYawRef.current = Math.min(360, accumulatedYawRef.current + delta);
            if (!gyroActiveRef.current && accumulatedYawRef.current > 8) {
              gyroActiveRef.current = true;
              setTrackingSource("gyro");
            }
          }
        }
        lastYawRef.current = raw;
      };

      window.addEventListener("deviceorientationabsolute", handleYaw, true);
      window.addEventListener("deviceorientation", handleYaw, true);
      orientationCleanupRef.current = () => {
        window.removeEventListener("deviceorientationabsolute", handleYaw, true);
        window.removeEventListener("deviceorientation", handleYaw, true);
      };

      requestAnimationFrame(async () => {
        const video = videoRef.current;
        if (!video || !streamRef.current) return;
        video.srcObject = streamRef.current;
        try {
          await video.play();
        } catch {
          // autoplay handled via muted + playsInline
        }

        sweepStartRef.current = performance.now();

        const tick = () => {
          if (finishingRef.current || !streamRef.current) return;
          const elapsed = performance.now() - sweepStartRef.current;

          let pct: number;
          if (gyroActiveRef.current) {
            pct = Math.min(100, (accumulatedYawRef.current / 360) * 100);
          } else {
            pct = Math.min(100, (elapsed / FALLBACK_SWEEP_MS) * 100);
          }

          setProgress(Math.round(pct));

          const targetCount = Math.min(
            TOTAL_SECTORS,
            Math.floor((pct / 100) * TOTAL_SECTORS) + (pct >= 4 ? 1 : 0)
          );

          if (
            videoRef.current &&
            videoRef.current.readyState >= 2 &&
            capturedRef.current.length < targetCount
          ) {
            const sectorIdx = capturedRef.current.length;
            const frame = captureVideoFrame(videoRef.current, sectorIdx);
            if (frame) {
              capturedRef.current = [...capturedRef.current, frame];
              setCapturedFrames(capturedRef.current);
            }
          }

          if (pct >= 100 && capturedRef.current.length >= TOTAL_SECTORS) {
            finishingRef.current = true;
            const finalFrames = capturedRef.current.slice(0, TOTAL_SECTORS);
            stopCameraResources();
            analyzeCapturedFrames(finalFrames);
            return;
          }

          rafRef.current = requestAnimationFrame(tick);
        };

        rafRef.current = requestAnimationFrame(tick);
      });
    } catch {
      stopCameraResources();
      setMode("idle");
      setError("Accès caméra refusé ou indisponible. Vous pouvez importer/filmer une vidéo 360° ci-dessous.");
    }
  };

  const cancelCameraScan = () => {
    finishingRef.current = true;
    stopCameraResources();
    setMode("idle");
    setProgress(0);
  };

  const handleVideoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setError(null);
    setMode("extracting");
    setProgress(0);
    setCapturedFrames([]);

    const objectUrl = URL.createObjectURL(file);
    try {
      const video = document.createElement("video");
      video.src = objectUrl;
      video.muted = true;
      video.playsInline = true;
      video.preload = "auto";

      await new Promise<void>((resolve, reject) => {
        const timeout = window.setTimeout(() => reject(new Error("Video load timeout")), 10000);
        video.onloadedmetadata = () => {
          window.clearTimeout(timeout);
          resolve();
        };
        video.onerror = () => {
          window.clearTimeout(timeout);
          reject(new Error("Video decode error"));
        };
      });

      const duration = Number.isFinite(video.duration) && video.duration > 0.3 ? video.duration : 3;
      const extracted: CapturedFrame[] = [];

      for (let i = 0; i < TOTAL_SECTORS; i++) {
        const ratio = (i + 0.5) / TOTAL_SECTORS;
        const targetTime = Math.min(duration - 0.05, Math.max(0.05, duration * ratio));

        await new Promise<void>((resolve) => {
          const t = window.setTimeout(resolve, 1500);
          video.onseeked = () => {
            window.clearTimeout(t);
            resolve();
          };
          video.currentTime = targetTime;
        });

        const frame = captureVideoFrame(video, i);
        if (frame) {
          extracted.push(frame);
          setCapturedFrames([...extracted]);
          setProgress(Math.round(((i + 1) / TOTAL_SECTORS) * 100));
        }
      }

      if (extracted.length === 0) {
        throw new Error("Aucune image extraite");
      }

      await analyzeCapturedFrames(extracted);
    } catch {
      setError("Impossible d'extraire les images de cette vidéo. Essayez un format MP4/MOV plus court.");
      setMode("idle");
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  };

  const ringRadius = 46;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = ringCircumference * (1 - progress / 100);

  return (
    <div className="space-y-4">
      {mode === "camera" && (
        <div className="relative overflow-hidden rounded-2xl border border-emerald-500/40 bg-black">
          <video
            ref={videoRef}
            playsInline
            muted
            autoPlay
            className="h-80 w-full object-cover sm:h-96"
          />

          <div className="pointer-events-none absolute inset-0 flex flex-col justify-between bg-gradient-to-b from-black/70 via-transparent to-black/80 p-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/40 bg-zinc-950/80 px-2.5 py-1 font-mono text-[10px] text-emerald-300 backdrop-blur">
                <RotateCw className="h-3 w-3 animate-spin" />
                <span>{trackingSource === "gyro" ? "Gyroscope 360°" : "Guidage 360°"}</span>
              </span>
              <button
                type="button"
                onClick={cancelCameraScan}
                className="pointer-events-auto flex items-center gap-1 rounded-full border border-zinc-700 bg-zinc-950/80 px-2.5 py-1 font-mono text-[10px] text-zinc-200 backdrop-blur hover:border-red-400"
              >
                <X className="h-3 w-3" />
                <span>Annuler</span>
              </button>
            </div>

            <div className="flex flex-col items-center gap-2">
              <div className="relative flex h-28 w-28 items-center justify-center">
                <svg className="h-28 w-28 -rotate-90" viewBox="0 0 112 112">
                  <circle
                    cx="56"
                    cy="56"
                    r={ringRadius}
                    fill="rgba(9,9,11,0.55)"
                    stroke="#27272a"
                    strokeWidth="6"
                  />
                  <circle
                    cx="56"
                    cy="56"
                    r={ringRadius}
                    fill="none"
                    stroke="#10b981"
                    strokeWidth="6"
                    strokeLinecap="round"
                    strokeDasharray={ringCircumference}
                    strokeDashoffset={ringOffset}
                    className="transition-all duration-150"
                  />
                </svg>
                <div className="absolute text-center font-mono">
                  <div className="text-lg font-bold leading-none text-white">{progress}%</div>
                  <div className="mt-0.5 text-[10px] text-emerald-300">
                    {Math.round((progress / 100) * 360)}° / 360°
                  </div>
                </div>
              </div>
              <p className="rounded-full bg-zinc-950/80 px-3 py-1 text-center text-[11px] font-medium text-zinc-100 backdrop-blur">
                Tournez lentement sur 360° autour de la pièce
              </p>
            </div>

            <div className="grid grid-cols-6 gap-1.5">
              {Array.from({ length: TOTAL_SECTORS }).map((_, idx) => {
                const done = idx < capturedFrames.length;
                return (
                  <div
                    key={idx}
                    className={`rounded-md border py-1 text-center font-mono text-[10px] transition ${
                      done
                        ? "border-emerald-400 bg-emerald-500/30 font-bold text-emerald-200"
                        : "border-zinc-700/80 bg-zinc-950/70 text-zinc-400"
                    }`}
                  >
                    {idx * 60}°
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {mode !== "camera" && (
        <div className="grid gap-2.5 sm:grid-cols-2">
          <button
            type="button"
            onClick={startLive360Scan}
            disabled={mode === "extracting" || mode === "analyzing"}
            className="flex flex-col items-center justify-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-4 text-center transition hover:bg-emerald-500/15 disabled:opacity-50"
          >
            <Camera className="h-6 w-6 text-emerald-400" />
            <span className="text-xs font-semibold text-emerald-200">
              {result ? "Refaire le Scan 360° Live" : "Scanner la Pièce en 360° (Caméra)"}
            </span>
            <span className="font-mono text-[10px] text-zinc-400">6 secteurs · Caméra arrière AR</span>
          </button>

          <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-zinc-800 bg-zinc-950 p-4 text-center transition hover:border-zinc-600">
            <Video className="h-6 w-6 text-zinc-300" />
            <span className="text-xs font-semibold text-zinc-200">Vidéo 360° (Filmer / Importer)</span>
            <span className="font-mono text-[10px] text-zinc-500">Extraction 6 frames en local</span>
            <input
              type="file"
              accept="video/*"
              capture="environment"
              onChange={handleVideoUpload}
              disabled={mode === "extracting" || mode === "analyzing"}
              className="hidden"
            />
          </label>
        </div>
      )}

      {(mode === "extracting" || mode === "analyzing") && (
        <div className="flex items-center justify-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 font-mono text-xs text-emerald-300">
          <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
          <span>
            {mode === "extracting"
              ? `Extraction des 6 keyframes 360° (${progress}%)...`
              : "Analyse IA 360° (humidité, moisissures, fissures)..."}
          </span>
        </div>
      )}

      {capturedFrames.length > 0 && (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between font-mono text-[10px] text-zinc-500">
            <span>KEYFRAMES 360° CAPTURÉES ({capturedFrames.length}/6)</span>
            <span>JPEG 640px</span>
          </div>
          <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-6">
            {capturedFrames.map((f) => (
              <div key={f.sector} className="relative overflow-hidden rounded-lg border border-zinc-800 bg-zinc-950">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={f.previewUrl} alt={`Secteur ${f.angleDeg}°`} className="h-16 w-full object-cover" />
                <span className="absolute bottom-0.5 right-0.5 rounded bg-black/75 px-1 font-mono text-[9px] text-emerald-300">
                  {f.angleDeg}°
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {error && (
        <div className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2.5 text-xs text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
          <span>{error}</span>
        </div>
      )}

      {result && mode !== "camera" && mode !== "analyzing" && (
        <div className="space-y-2.5 rounded-xl border border-zinc-800 bg-zinc-950 p-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/80 pb-2 font-mono">
            <span className="inline-flex items-center gap-1.5 text-emerald-400">
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span>
                Scan {result.coverageDeg ?? 360}° ({result.framesAnalyzed ?? 6} secteurs)
              </span>
            </span>
            <div className="flex items-center gap-2"><span className={`rounded-full px-2 py-0.5 text-[10px] font-medium border ${result.engine === "gemini" ? "bg-emerald-500/20 text-emerald-300 border-emerald-500/30" : "bg-zinc-800 text-zinc-400 border-zinc-700"}`}>{result.engine === "gemini" ? "IA Gemini Active" : "Moteur OMS"}</span><span className="font-bold text-white">Score Murs : {result.wallScore}/100</span></div>
          </div>

          <div className="grid grid-cols-3 gap-2 text-center font-mono">
            <div className="rounded-lg border border-zinc-800 bg-zinc-900 p-2">
              <div className="text-[10px] text-zinc-500">HUMIDITÉ</div>
              <div className={`mt-0.5 font-bold ${result.humidityRisk > 60 ? "text-red-400" : "text-emerald-400"}`}>
                {result.humidityRisk}%
              </div>
            </div>
            <div className="rounded-lg border border-zinc-800 bg-zinc-900 p-2">
              <div className="text-[10px] text-zinc-500">MOISISSURE</div>
              <div className={`mt-0.5 font-bold ${result.moldDetected ? "text-red-400" : "text-emerald-400"}`}>
                {result.moldDetected ? "DÉTECTÉ" : "Aucun"}
              </div>
            </div>
            <div className="rounded-lg border border-zinc-800 bg-zinc-900 p-2">
              <div className="text-[10px] text-zinc-500">FISSURES</div>
              <div
                className={`mt-0.5 font-bold ${
                  result.cracksDetected || result.fissuresDetected ? "text-amber-400" : "text-emerald-400"
                }`}
              >
                {result.cracksDetected || result.fissuresDetected ? "DÉTECTÉ" : "Aucune"}
              </div>
            </div>
          </div>

          <p className="text-zinc-300">{result.visualSummary}</p>

          {result.observations && result.observations.length > 0 && (
            <ul className="space-y-1 border-t border-zinc-800/80 pt-2 font-mono text-[11px] text-zinc-400">
              {result.observations.slice(0, 6).map((obs, idx) => (
                <li key={idx} className="leading-snug">
                  • {obs}
                </li>
              ))}
            </ul>
          )}

          <button
            type="button"
            onClick={startLive360Scan}
            className="inline-flex items-center gap-1.5 pt-1 font-mono text-[11px] text-zinc-400 hover:text-emerald-300"
          >
            <RefreshCw className="h-3 w-3" />
            <span>Relancer un balayage 360°</span>
          </button>
        </div>
      )}
    </div>
  );
}
