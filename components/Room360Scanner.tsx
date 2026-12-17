"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import {
  Camera,
  Check,
  Video,
  Loader2,
  RotateCw,
  Sparkles,
  X,
  RefreshCw,
} from "lucide-react";
import { WallAnalysis } from "@/lib/types";
import {
  OrbitPopIcon,
  ScanHeroPill,
  ScanSensorOrb,
  StepChrome,
} from "@/components/ScanMotion";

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

const TOTAL_SECTORS = 4;
const FALLBACK_SWEEP_MS = 8000;
const MIN_MEAN_BRIGHTNESS = 6;
const MAX_CAPTURE_WIDTH = 800;
const JPEG_QUALITY = 0.8;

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
  if (video.readyState < 2) return null;
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (!vw || !vh) return null;

  const scale = Math.min(1, MAX_CAPTURE_WIDTH / vw);
  const width = Math.max(1, Math.round(vw * scale));
  const height = Math.max(1, Math.round(vh * scale));

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;

  ctx.drawImage(video, 0, 0, width, height);
  const metrics = computeCanvasMetrics(ctx, width, height);

  // Reject solid-black or unprimed frames
  if (metrics.avgLuma < MIN_MEAN_BRIGHTNESS) {
    return null;
  }

  const previewUrl = canvas.toDataURL("image/jpeg", JPEG_QUALITY);
  const base64 = previewUrl.split(",")[1] || "";
  if (base64.length < 256) return null;

  return {
    sector,
    angleDeg: sector * Math.round(360 / TOTAL_SECTORS),
    base64,
    previewUrl,
    metrics,
  };
}

function waitForDecodedFrame(video: HTMLVideoElement): Promise<void> {
  return new Promise<void>((resolve) => {
    const vWithRvfc = video as HTMLVideoElement & {
      requestVideoFrameCallback?: (cb: () => void) => number;
    };
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      resolve();
    };

    const safety = window.setTimeout(done, 220);

    if (typeof vWithRvfc.requestVideoFrameCallback === "function") {
      try {
        vWithRvfc.requestVideoFrameCallback(() => {
          window.clearTimeout(safety);
          done();
        });
        return;
      } catch {
        // Fallback below
      }
    }

    requestAnimationFrame(() => {
      window.setTimeout(() => {
        window.clearTimeout(safety);
        done();
      }, 120);
    });
  });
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
      const validFrames = frames.filter(
        (f) => f.base64.length >= 256 && f.metrics.avgLuma >= MIN_MEAN_BRIGHTNESS
      );
      if (validFrames.length === 0) {
        setError("Aucune image exploitable (capture noire). Vérifiez l'éclairage et réessayez.");
        setMode("idle");
        return;
      }

      setMode("analyzing");
      setError(null);
      try {
        const res = await fetch("/api/analyze-wall", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            frames: validFrames.slice(0, TOTAL_SECTORS).map((f) => f.base64),
            frameMetrics: validFrames.slice(0, TOTAL_SECTORS).map((f) => f.metrics),
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data?.error || "Échec de l'analyse 360°");

        const cracks = Boolean(data.cracksDetected ?? data.fissuresDetected);
        onComplete({
          humidityRisk: data.humidityRisk ?? 45,
          moldDetected: Boolean(data.moldDetected),
          fissuresDetected: cracks,
          cracksDetected: cracks,
          visualSummary: data.visualSummary || "Balayage 360° analysé.",
          wallScore: data.wallScore ?? 65,
          coverageDeg: data.coverageDeg ?? 360,
          framesAnalyzed: data.framesAnalyzed ?? validFrames.length,
          observations: Array.isArray(data.observations) ? data.observations : undefined,
          engine: data.engine === "gemini" ? "gemini" : "oms-fallback",
        });
        setMode("done");
      } catch {
        setError("Erreur d'analyse des images. Réessayez.");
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
      setError("Caméra indisponible. Importez une vidéo 360°.");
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

      // Wait for React to mount the visible <video> element
      const waitForVideoElement = async (): Promise<HTMLVideoElement | null> => {
        for (let attempt = 0; attempt < 20; attempt++) {
          if (videoRef.current) return videoRef.current;
          await new Promise((r) => requestAnimationFrame(() => r(undefined)));
        }
        return null;
      };

      const video = await waitForVideoElement();
      if (!video || !streamRef.current) {
        stopCameraResources();
        setMode("idle");
        setError("Initialisation caméra impossible. Réessayez.");
        return;
      }

      video.srcObject = streamRef.current;
      try {
        await video.play();
      } catch {
        // autoplay handled via muted + playsInline
      }

      // Wait briefly for camera sensor auto-exposure to deliver non-black pixels
      await new Promise((r) => window.setTimeout(r, 350));

      sweepStartRef.current = performance.now();
      let lastCaptureAttemptAt = 0;

      const tick = () => {
        if (finishingRef.current || !streamRef.current) return;
        const now = performance.now();
        const elapsed = now - sweepStartRef.current;

        let pct: number;
        if (gyroActiveRef.current) {
          pct = Math.min(100, (accumulatedYawRef.current / 360) * 100);
        } else {
          pct = Math.min(100, (elapsed / FALLBACK_SWEEP_MS) * 100);
        }

        setProgress(Math.round(pct));

        const targetCount = Math.min(
          TOTAL_SECTORS,
          Math.floor((pct / 100) * TOTAL_SECTORS) + (pct >= 8 ? 1 : 0)
        );

        if (
          videoRef.current &&
          videoRef.current.readyState >= 2 &&
          videoRef.current.videoWidth > 0 &&
          videoRef.current.videoHeight > 0 &&
          capturedRef.current.length < targetCount &&
          now - lastCaptureAttemptAt > 180
        ) {
          lastCaptureAttemptAt = now;
          const sectorIdx = capturedRef.current.length;
          const frame = captureVideoFrame(videoRef.current, sectorIdx);
          if (frame) {
            capturedRef.current = [...capturedRef.current, frame];
            setCapturedFrames(capturedRef.current);
          }
        }

        const sweepComplete = pct >= 100;
        const timedOutWaiting = sweepComplete && elapsed > FALLBACK_SWEEP_MS + 3500;

        if (
          (sweepComplete && capturedRef.current.length >= TOTAL_SECTORS) ||
          timedOutWaiting
        ) {
          finishingRef.current = true;

          // Final grab before stopping tracks if we still need a frame
          if (
            videoRef.current &&
            capturedRef.current.length < TOTAL_SECTORS &&
            videoRef.current.readyState >= 2
          ) {
            const extra = captureVideoFrame(videoRef.current, capturedRef.current.length);
            if (extra) {
              capturedRef.current = [...capturedRef.current, extra];
              setCapturedFrames(capturedRef.current);
            }
          }

          const finalFrames = capturedRef.current.slice(0, TOTAL_SECTORS);
          stopCameraResources();

          if (finalFrames.length === 0) {
            setError("Aucune image nette capturée (flux noir). Vérifiez l'éclairage et réessayez.");
            setMode("idle");
            return;
          }

          analyzeCapturedFrames(finalFrames);
          return;
        }

        rafRef.current = requestAnimationFrame(tick);
      };

      rafRef.current = requestAnimationFrame(tick);
    } catch {
      stopCameraResources();
      setMode("idle");
      setError("Accès caméra refusé. Importez une vidéo 360°.");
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
    let tempVideo: HTMLVideoElement | null = null;

    try {
      // Mount visibly (tiny opacity) so iOS Safari & Android Chrome decode frames cleanly
      const video = document.createElement("video");
      video.src = objectUrl;
      video.muted = true;
      video.playsInline = true;
      video.setAttribute("playsinline", "true");
      video.setAttribute("muted", "true");
      video.preload = "auto";
      video.style.position = "fixed";
      video.style.left = "0";
      video.style.top = "0";
      video.style.width = "2px";
      video.style.height = "2px";
      video.style.opacity = "0.001";
      video.style.pointerEvents = "none";
      video.style.zIndex = "-1";
      document.body.appendChild(video);
      tempVideo = video;
      video.load();

      await new Promise<void>((resolve, reject) => {
        const timeout = window.setTimeout(() => reject(new Error("Délai de chargement dépassé")), 12000);
        const onReady = () => {
          window.clearTimeout(timeout);
          resolve();
        };
        video.onloadeddata = onReady;
        video.onerror = () => {
          window.clearTimeout(timeout);
          reject(new Error("Erreur de décodage vidéo"));
        };
      });

      // Prime mobile Safari decoder with a brief muted play/pause
      try {
        await video.play();
        await new Promise((r) => window.setTimeout(r, 120));
        video.pause();
      } catch {
        // Proceed with seeked extraction
      }

      const duration = Number.isFinite(video.duration) && video.duration > 0.3 ? video.duration : 3;
      const extracted: CapturedFrame[] = [];

      const seekAndCapture = async (targetTime: number, sectorIdx: number): Promise<CapturedFrame | null> => {
        const safeTime = Math.min(Math.max(0.05, targetTime), Math.max(0.05, duration - 0.05));
        await new Promise<void>((resolve) => {
          const timeout = window.setTimeout(resolve, 1800);
          const onSeeked = () => {
            window.clearTimeout(timeout);
            video.removeEventListener("seeked", onSeeked);
            resolve();
          };
          video.addEventListener("seeked", onSeeked);
          video.currentTime = safeTime;
        });

        await waitForDecodedFrame(video);
        return captureVideoFrame(video, sectorIdx);
      };

      for (let i = 0; i < TOTAL_SECTORS; i++) {
        const ratio = (i + 0.5) / TOTAL_SECTORS;
        const baseTime = duration * ratio;

        let frame = await seekAndCapture(baseTime, i);
        // Retry slightly offset timestamps if a black frame was encountered
        if (!frame) {
          frame = await seekAndCapture(baseTime + 0.25, i);
        }
        if (!frame) {
          frame = await seekAndCapture(Math.max(0.1, baseTime - 0.25), i);
        }

        if (frame) {
          extracted.push(frame);
          setCapturedFrames([...extracted]);
        }
        setProgress(Math.round(((i + 1) / TOTAL_SECTORS) * 100));
      }

      if (extracted.length === 0) {
        setError("Aucune image nette extraite de la vidéo (images noires). Filmez dans une pièce éclairée et réessayez.");
        setMode("idle");
        return;
      }

      await analyzeCapturedFrames(extracted);
    } catch {
      setError("Format vidéo non lisible. Essayez une courte vidéo MP4 ou MOV.");
      setMode("idle");
    } finally {
      if (tempVideo) {
        tempVideo.pause();
        tempVideo.removeAttribute("src");
        tempVideo.load();
        tempVideo.remove();
      }
      URL.revokeObjectURL(objectUrl);
    }
  };

  const ringRadius = 46;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = ringCircumference * (1 - progress / 100);

  const showHeroOrProcessing =
    mode !== "camera" && (!result || mode === "extracting" || mode === "analyzing");
  const showResults =
    mode !== "camera" && Boolean(result) && mode !== "extracting" && mode !== "analyzing";

  return (
    <div className="flex flex-col gap-5">
      {/* Branch 1: Live Camera AR 360° View — <video> isolated & HUD locked high-contrast dark in both themes */}
      {mode === "camera" && (
        <div className="relative overflow-hidden rounded-3xl border border-[#CBD5E1] bg-black dark:border-white/[0.14]">
          <video
            ref={videoRef}
            playsInline
            muted
            autoPlay
            className="h-[340px] w-full object-cover"
          />

          <div className="pointer-events-none absolute inset-0 flex flex-col justify-between bg-gradient-to-b from-black/65 via-transparent to-black/75 p-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ScanSensorOrb size="sm" tone="obsidian" forceDarkHud pulse>
                  <Camera className="h-3.5 w-3.5" strokeWidth={1.9} />
                </ScanSensorOrb>
                <ScanHeroPill
                  as="div"
                  variant="glass"
                  forceDarkHud
                  impulseKey="step-4-camera"
                  className="inline-flex h-8 px-3 text-[11px] font-medium"
                >
                  <RotateCw className="h-3 w-3 animate-spin" strokeWidth={1.75} />
                  <span>{trackingSource === "gyro" ? "Gyroscope 360°" : "Guidage 360°"}</span>
                </ScanHeroPill>
              </div>
              <button
                type="button"
                onClick={cancelCameraScan}
                aria-label="Annuler"
                className="pointer-events-auto flex h-9 w-9 items-center justify-center rounded-full border border-white/[0.18] bg-black/50 text-white backdrop-blur-xl hover:bg-black/70"
              >
                <X className="h-4 w-4" strokeWidth={1.75} />
              </button>
            </div>

            <div className="flex flex-col items-center gap-2.5">
              <div className="relative flex h-28 w-28 items-center justify-center">
                <svg className="h-28 w-28 -rotate-90" viewBox="0 0 112 112">
                  <circle
                    cx="56"
                    cy="56"
                    r={ringRadius}
                    fill="rgba(15,20,27,0.58)"
                    stroke="rgba(255,255,255,0.18)"
                    strokeWidth="5"
                  />
                  <circle
                    cx="56"
                    cy="56"
                    r={ringRadius}
                    fill="none"
                    stroke="#FFFFFF"
                    strokeWidth="5"
                    strokeLinecap="round"
                    strokeDasharray={ringCircumference}
                    strokeDashoffset={ringOffset}
                    className="transition-all duration-150"
                  />
                </svg>
                <div className="absolute text-center">
                  <div className="text-xl font-bold leading-none text-white">
                    {Math.round((progress / 100) * 360)}°
                  </div>
                  <div className="mt-0.5 text-[11px] text-white/65">{progress}%</div>
                </div>
              </div>
              <p className="rounded-full bg-black/60 px-3.5 py-1 text-xs font-medium text-white backdrop-blur-xl">
                Tournez lentement sur 360°
              </p>
            </div>

            <div className="grid grid-cols-4 gap-1.5">
              {Array.from({ length: TOTAL_SECTORS }).map((_, idx) => {
                const done = idx < capturedFrames.length;
                return (
                  <div
                    key={idx}
                    className={`rounded-full py-1 text-center text-[10px] font-medium transition ${
                      done
                        ? "bg-white text-[#0F141B]"
                        : "border border-white/[0.16] bg-black/50 text-white/70"
                    }`}
                  >
                    {idx * 90}°
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Branch 2: Idle / Extraction / Analyzing Hero — Anchor B scales up to 80px orb, Anchor A docks as vision status bar */}
      {showHeroOrProcessing && (
        <div className="flex flex-col items-center gap-4 py-2 text-center">
          <div className="relative flex items-center justify-center">
            <OrbitPopIcon
              delay={0.22}
              originOffset={{ x: 16, y: 12 }}
              initialRotate={-18}
              className="pointer-events-none absolute -left-8 -top-1 z-20"
            >
              <span className="flex h-7 w-7 items-center justify-center rounded-full border border-[#CBD5E1] bg-white text-[#059669] shadow-[0_8px_18px_rgba(70,85,104,0.14)] backdrop-blur-xl dark:border-white/[0.16] dark:bg-[#171E28]/95 dark:text-[#10B981] dark:shadow-[0_8px_20px_rgba(0,0,0,0.55)]">
                <Sparkles className="h-3.5 w-3.5" strokeWidth={2} />
              </span>
            </OrbitPopIcon>

            <OrbitPopIcon
              delay={0.29}
              originOffset={{ x: -16, y: -12 }}
              initialRotate={18}
              className="pointer-events-none absolute -bottom-1 -right-8 z-20"
            >
              <span className="flex h-7 w-7 items-center justify-center rounded-full border border-[#CBD5E1] bg-white text-[#465568] shadow-[0_8px_18px_rgba(70,85,104,0.14)] backdrop-blur-xl dark:border-white/[0.16] dark:bg-[#171E28]/95 dark:text-white/85 dark:shadow-[0_8px_20px_rgba(0,0,0,0.55)]">
                <RotateCw className="h-3.5 w-3.5" strokeWidth={2} />
              </span>
            </OrbitPopIcon>

            <ScanSensorOrb
              size="xl"
              tone={mode === "extracting" || mode === "analyzing" ? "emerald" : "glass"}
              pulse={mode === "extracting" || mode === "analyzing"}
            >
              {mode === "extracting" || mode === "analyzing" ? (
                <Loader2 className="h-8 w-8 animate-spin" strokeWidth={1.75} />
              ) : (
                <Camera className="h-8 w-8" strokeWidth={1.75} />
              )}
            </ScanSensorOrb>
          </div>

          <div className="flex flex-col items-center">
            <StepChrome delay={0.04}>
              <div className="text-[36px] font-bold leading-none tracking-[-0.03em] text-[#465568] dark:text-white">
                {mode === "extracting" ? `${progress}%` : "360°"}
              </div>
            </StepChrome>

            <div className="mt-2.5 flex justify-center">
              <ScanHeroPill
                as="div"
                variant="glass"
                impulseKey={`step-4-${mode}`}
                className="inline-flex h-9 px-4 text-xs font-medium"
              >
                <span className="h-1.5 w-1.5 rounded-full bg-[#10B981]" />
                <span>
                  {mode === "extracting"
                    ? "Extraction des 4 vues nettes..."
                    : mode === "analyzing"
                    ? "Analyse IA Gemini en cours..."
                    : "4 secteurs • Humidité & fissures"}
                </span>
              </ScanHeroPill>
            </div>
          </div>
        </div>
      )}

      {/* Captured Keyframes Preview Strip */}
      {capturedFrames.length > 0 && mode !== "camera" && (
        <StepChrome delay={0.06} className="space-y-1.5">
          <div className="text-center text-[11px] text-[#5D6A7B] dark:text-white/45">
            {capturedFrames.length} vue{capturedFrames.length > 1 ? "s" : ""} capturée{capturedFrames.length > 1 ? "s" : ""}
          </div>
          <div className="grid grid-cols-4 gap-2">
            {capturedFrames.map((f) => (
              <div
                key={f.sector}
                className="relative overflow-hidden rounded-xl border border-[#CBD5E1] bg-[#171E28] dark:border-white/[0.12] dark:bg-[#0F141B]"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={f.previewUrl}
                  alt={`Vue ${f.angleDeg}°`}
                  className="h-16 w-full object-cover"
                />
                <span className="absolute bottom-1 right-1 rounded bg-black/65 px-1.5 py-0.5 text-[9px] font-medium text-white/90">
                  {f.angleDeg}°
                </span>
              </div>
            ))}
          </div>
        </StepChrome>
      )}

      {/* Branch 3: Results View — Anchor B docks as emerald check orb, Anchor A holds active AI engine pill */}
      {showResults && result && (
        <div className="space-y-5">
          <div className="flex flex-col items-center text-center">
            <div className="mb-3 flex items-center justify-center">
              <ScanSensorOrb size="md" tone="emerald">
                <Check className="h-5 w-5" strokeWidth={2.4} />
              </ScanSensorOrb>
            </div>

            <StepChrome delay={0.03}>
              <div className="text-[44px] font-bold leading-none tracking-[-0.03em] text-[#465568] dark:text-white">
                {result.wallScore}
                <span className="text-xl font-medium text-[#7B8796] dark:text-white/45">/100</span>
              </div>
            </StepChrome>

            <div className="mt-2.5 flex justify-center">
              <ScanHeroPill
                as="div"
                variant="glass"
                impulseKey="step-4-result"
                className="inline-flex h-9 px-4 text-[11px] font-medium"
              >
                {result.engine === "gemini" && <span className="h-1.5 w-1.5 rounded-full bg-[#10B981]" />}
                <span>{result.engine === "gemini" ? "IA Gemini Active" : "Moteur OMS"}</span>
              </ScanHeroPill>
            </div>
          </div>

          <StepChrome delay={0.06} className="space-y-4">
            <div className="grid grid-cols-3 text-center">
              <div>
                <div className="text-lg font-semibold text-[#465568] dark:text-white">
                  {result.humidityRisk}%
                </div>
                <div className="mt-0.5 text-[11px] text-[#5D6A7B] dark:text-white/45">Humidité</div>
              </div>
              <div>
                <div className="text-lg font-semibold text-[#465568] dark:text-white">
                  {result.moldDetected ? "Oui" : "Non"}
                </div>
                <div className="mt-0.5 text-[11px] text-[#5D6A7B] dark:text-white/45">Moisissure</div>
              </div>
              <div>
                <div className="text-lg font-semibold text-[#465568] dark:text-white">
                  {result.cracksDetected || result.fissuresDetected ? "Oui" : "Non"}
                </div>
                <div className="mt-0.5 text-[11px] text-[#5D6A7B] dark:text-white/45">Fissures</div>
              </div>
            </div>

            <div className="rounded-2xl border border-[#CBD5E1] bg-white px-4 py-3 text-xs leading-relaxed text-[#2B3645] shadow-sm dark:border-white/[0.10] dark:bg-white/[0.05] dark:text-white/80 dark:shadow-none">
              {result.visualSummary}
            </div>
          </StepChrome>
        </div>
      )}

      {error && (
        <p className="text-center text-xs text-[#5D6A7B] dark:text-white/65">{error}</p>
      )}

      {/* Primary & Secondary Actions */}
      {mode !== "camera" && (
        <StepChrome delay={0.08} className="flex flex-col gap-2.5">
          <button
            type="button"
            onClick={startLive360Scan}
            disabled={mode === "extracting" || mode === "analyzing"}
            className={`flex h-[52px] w-full items-center justify-center gap-2 rounded-full px-6 text-[15px] font-semibold transition active:scale-[0.99] disabled:opacity-50 ${
              result
                ? "border border-[#CBD5E1] bg-white text-[#465568] hover:bg-[#ECEFF3] dark:border-white/[0.14] dark:bg-white/[0.08] dark:text-white dark:backdrop-blur-xl dark:hover:bg-white/[0.14]"
                : "bg-[#465568] text-white shadow-[0_10px_28px_rgba(70,85,104,0.24)] hover:bg-[#374454] dark:bg-white dark:text-[#0F141B] dark:shadow-none dark:hover:bg-white/90"
            }`}
          >
            {result ? (
              <RefreshCw className="h-4 w-4" strokeWidth={1.75} />
            ) : (
              <Camera className="h-4 w-4" strokeWidth={1.75} />
            )}
            <span>{result ? "Refaire le scan 360°" : "Scanner en 360°"}</span>
          </button>

          {!result && (
            <label className="flex h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-full border border-[#CBD5E1] bg-white px-5 text-xs font-semibold text-[#465568] transition hover:bg-[#ECEFF3] dark:border-white/[0.14] dark:bg-white/[0.08] dark:text-white dark:backdrop-blur-xl dark:hover:bg-white/[0.14]">
              <Video className="h-4 w-4" strokeWidth={1.75} />
              <span>Importer une vidéo 360°</span>
              <input
                type="file"
                accept="video/*"
                capture="environment"
                onChange={handleVideoUpload}
                disabled={mode === "extracting" || mode === "analyzing"}
                className="hidden"
              />
            </label>
          )}
        </StepChrome>
      )}
    </div>
  );
}
