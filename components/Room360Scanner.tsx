"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import { motion, useReducedMotion } from "framer-motion";
import {
  Building2,
  Camera,
  Check,
  Flashlight,
  FlashlightOff,
  ImagePlus,
  Loader2,
  RefreshCw,
  RotateCw,
  Sparkles,
  Video,
  Wind,
  X,
} from "lucide-react";
import {
  BuildingPhysics,
  FloorLevel,
  VentilationType,
  WallAnalysis,
  WeatherBaseline7d,
} from "@/lib/types";
import { triggerHaptic } from "@/lib/haptics";
import {
  OrbitPopIcon,
  ScanHeroPill,
  ScanSensorOrb,
  StepChrome,
} from "@/components/ScanMotion";
import AiOrb from "@/components/AiOrb";

type HotspotZone = "ceiling_corner" | "window_frame" | "baseboard";
type HotspotIndex = 0 | 1 | 2;

interface Props {
  result: WallAnalysis | null;
  onComplete: (res: WallAnalysis) => void;
  buildingPhysics: BuildingPhysics;
  onChangeBuildingPhysics: (physics: BuildingPhysics) => void;
  weatherBaseline7d: WeatherBaseline7d;
  solarOrientation: string;
}

interface FrameMetrics {
  avgLuma: number;
  darkPatchRatio: number;
  stainRatio: number;
  edgeContrast: number;
}

interface CapturedFrame {
  sector: number;
  angleDeg: number;
  hotspotZone?: HotspotZone;
  base64: string;
  previewUrl: string;
  metrics: FrameMetrics;
}

interface TorchCapabilities extends MediaTrackCapabilities {
  torch?: boolean;
}

interface TorchConstraintSet extends MediaTrackConstraintSet {
  torch?: boolean;
}

interface HotspotSpec {
  zone: HotspotZone;
  shortLabel: string;
  title: string;
  cameraPrompt: string;
  subtitle: string;
}

const HOTSPOTS: readonly [HotspotSpec, HotspotSpec, HotspotSpec] = [
  {
    zone: "ceiling_corner",
    shortLabel: "Plafond",
    title: "Angle plafond / mur extérieur",
    cameraPrompt: "Visez l'angle plafond / mur extérieur",
    subtitle: "Détection condensation & pont thermique",
  },
  {
    zone: "window_frame",
    shortLabel: "Fenêtre",
    title: "Sous la fenêtre / cadre",
    cameraPrompt: "Visez sous la fenêtre / cadre",
    subtitle: "Détection infiltration pluie",
  },
  {
    zone: "baseboard",
    shortLabel: "Plinthe",
    title: "Bas du mur / plinthe (ou mur SdB)",
    cameraPrompt: "Visez le bas du mur / plinthe",
    subtitle: "Détection remontée capillaire & salpêtre",
  },
] as const;

const ANALYSIS_STAGES = [
  "Fusion météo 7j",
  "Analyse 3 zones",
  "Calibration OMS",
] as const;

const PHYSICS_PILL_SPRING = {
  type: "spring" as const,
  stiffness: 460,
  damping: 32,
  mass: 0.75,
};

const HOTSPOT_ZONES: HotspotZone[] = ["ceiling_corner", "window_frame", "baseboard"];

const FLOOR_OPTIONS: { value: FloorLevel; label: string }[] = [
  { value: "rdc", label: "RDC" },
  { value: "middle", label: "Intermédiaire" },
  { value: "top", label: "Dernier étage" },
];

const VENTILATION_OPTIONS: { value: VentilationType; label: string }[] = [
  { value: "mono", label: "1 façade" },
  { value: "cross", label: "Traversant (2+)" },
];

const TOTAL_SECTORS = 4;
const FALLBACK_SWEEP_MS = 8000;
const MIN_MEAN_BRIGHTNESS = 6;
const MAX_CAPTURE_WIDTH = 800;
const JPEG_QUALITY = 0.8;

function computeCanvasMetrics(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number
): FrameMetrics {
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

function captureDrawableSource(
  source: HTMLVideoElement | HTMLImageElement,
  srcW: number,
  srcH: number,
  sector: number,
  hotspotZone?: HotspotZone
): CapturedFrame | null {
  if (!srcW || !srcH) return null;

  const scale = Math.min(1, MAX_CAPTURE_WIDTH / srcW);
  const width = Math.max(1, Math.round(srcW * scale));
  const height = Math.max(1, Math.round(srcH * scale));

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;

  ctx.drawImage(source, 0, 0, width, height);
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
    angleDeg: hotspotZone ? sector * 120 : sector * Math.round(360 / TOTAL_SECTORS),
    hotspotZone,
    base64,
    previewUrl,
    metrics,
  };
}

function captureVideoFrame(
  video: HTMLVideoElement,
  sector: number,
  hotspotZone?: HotspotZone
): CapturedFrame | null {
  if (video.readyState < 2) return null;
  return captureDrawableSource(video, video.videoWidth, video.videoHeight, sector, hotspotZone);
}

function captureImageFile(file: File, index: HotspotIndex): Promise<CapturedFrame | null> {
  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const frame = captureDrawableSource(
          img,
          img.naturalWidth,
          img.naturalHeight,
          index,
          HOTSPOTS[index].zone
        );
        resolve(frame);
      } catch {
        resolve(null);
      } finally {
        URL.revokeObjectURL(objectUrl);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(null);
    };
    img.src = objectUrl;
  });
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

export default function Room360Scanner({
  result,
  onComplete,
  buildingPhysics,
  onChangeBuildingPhysics,
  weatherBaseline7d,
  solarOrientation,
}: Props) {
  const reducedMotion = Boolean(useReducedMotion());
  const [mode, setMode] = useState<
    "idle" | "hotspot-camera" | "camera-360" | "extracting" | "analyzing" | "done"
  >("idle");
  const [analysisKind, setAnalysisKind] = useState<"hotspots" | "360">("hotspots");
  const [analysisStage, setAnalysisStage] = useState<0 | 1 | 2>(0);
  const [isReinspecting, setIsReinspecting] = useState(false);

  // Guided 3-Hotspot state
  const [hotspotFrames, setHotspotFrames] = useState<
    [CapturedFrame | null, CapturedFrame | null, CapturedFrame | null]
  >([null, null, null]);
  const [activeHotspotIndex, setActiveHotspotIndex] = useState<HotspotIndex>(0);
  const [shutterFlash, setShutterFlash] = useState(false);
  const [bracketLocked, setBracketLocked] = useState(false);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);

  // Secondary 360° / Video state
  const [progress, setProgress] = useState(0);
  const [captured360Frames, setCaptured360Frames] = useState<CapturedFrame[]>([]);
  const [trackingSource, setTrackingSource] = useState<"gyro" | "timer">("timer");

  const [error, setError] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const orientationCleanupRef = useRef<(() => void) | null>(null);
  const hotspotPhotoInputRef = useRef<HTMLInputElement | null>(null);
  const photoUploadSlotRef = useRef<HotspotIndex>(0);
  const hotspotFramesRef = useRef<
    [CapturedFrame | null, CapturedFrame | null, CapturedFrame | null]
  >([null, null, null]);

  const accumulatedYawRef = useRef(0);
  const lastYawRef = useRef<number | null>(null);
  const gyroActiveRef = useRef(false);
  const sweepStartRef = useRef(0);
  const captured360Ref = useRef<CapturedFrame[]>([]);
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
      const tracks = streamRef.current.getTracks();
      tracks.forEach((t) => {
        try {
          const resetTorch: TorchConstraintSet = { torch: false };
          void t.applyConstraints({ advanced: [resetTorch] }).catch(() => {});
        } catch {
          // ignore unsupported constraint reset
        }
        t.stop();
      });
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setTorchOn(false);
    setTorchSupported(false);
  }, []);

  useEffect(() => {
    return () => {
      stopCameraResources();
    };
  }, [stopCameraResources]);

  useEffect(() => {
    if (mode !== "analyzing") {
      setAnalysisStage(0);
      return;
    }
    setAnalysisStage(0);
    const t1 = window.setTimeout(() => setAnalysisStage(1), 700);
    const t2 = window.setTimeout(() => setAnalysisStage(2), 1450);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [mode]);

  const waitForVideoElement = useCallback(async (): Promise<HTMLVideoElement | null> => {
    for (let attempt = 0; attempt < 20; attempt++) {
      if (videoRef.current) return videoRef.current;
      await new Promise((r) => requestAnimationFrame(() => r(undefined)));
    }
    return null;
  }, []);

  const analyzeHotspotFrames = useCallback(
    async (frames: [CapturedFrame, CapturedFrame, CapturedFrame]) => {
      const valid = frames.every(
        (f) => f.base64.length >= 256 && f.metrics.avgLuma >= MIN_MEAN_BRIGHTNESS
      );
      if (!valid) {
        setError("Une des 3 captures est trop sombre. Reprenez la vue concernée.");
        setMode("idle");
        return;
      }

      setAnalysisKind("hotspots");
      setMode("analyzing");
      setError(null);
      try {
        const res = await fetch("/api/analyze-wall", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            mode: "hotspots",
            hotspotZones: HOTSPOT_ZONES,
            frames: frames.map((f) => f.base64),
            frameMetrics: frames.map((f) => f.metrics),
            buildingPhysics,
            weatherBaseline7d,
            solarOrientation,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data?.error || "Échec de l'analyse des 3 points");

        const cracks = Boolean(data.cracksDetected ?? data.fissuresDetected);
        onComplete({
          humidityRisk: data.humidityRisk ?? 45,
          moldDetected: Boolean(data.moldDetected),
          fissuresDetected: cracks,
          cracksDetected: cracks,
          visualSummary: data.visualSummary || "Inspection guidée 3 points analysée.",
          wallScore: data.wallScore ?? 65,
          coverageDeg: data.coverageDeg ?? 270,
          framesAnalyzed: data.framesAnalyzed ?? frames.length,
          observations: Array.isArray(data.observations) ? data.observations : undefined,
          engine: data.engine === "gemini" ? "gemini" : "oms-fallback",
          humidityRange:
            Array.isArray(data.humidityRange) && data.humidityRange.length === 2
              ? [Number(data.humidityRange[0]), Number(data.humidityRange[1])]
              : undefined,
          confidenceScore:
            typeof data.confidenceScore === "number" ? data.confidenceScore : undefined,
          buildingPhysics: data.buildingPhysics ?? buildingPhysics,
          weatherBaseline7d: data.weatherBaseline7d ?? weatherBaseline7d,
          hotspotFindings: Array.isArray(data.hotspotFindings)
            ? data.hotspotFindings
            : undefined,
        });
        triggerHaptic("success");
        setIsReinspecting(false);
        setMode("done");
      } catch {
        setError("Erreur d'analyse des 3 points. Réessayez.");
        setMode("idle");
      }
    },
    [buildingPhysics, onComplete, solarOrientation, weatherBaseline7d]
  );

  const analyze360Frames = useCallback(
    async (frames: CapturedFrame[]) => {
      const validFrames = frames.filter(
        (f) => f.base64.length >= 256 && f.metrics.avgLuma >= MIN_MEAN_BRIGHTNESS
      );
      if (validFrames.length === 0) {
        setError("Aucune image exploitable (capture noire). Vérifiez l'éclairage et réessayez.");
        setMode("idle");
        return;
      }

      setAnalysisKind("360");
      setMode("analyzing");
      setError(null);
      try {
        const res = await fetch("/api/analyze-wall", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            mode: "360",
            frames: validFrames.slice(0, TOTAL_SECTORS).map((f) => f.base64),
            frameMetrics: validFrames.slice(0, TOTAL_SECTORS).map((f) => f.metrics),
            buildingPhysics,
            weatherBaseline7d,
            solarOrientation,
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
          humidityRange:
            Array.isArray(data.humidityRange) && data.humidityRange.length === 2
              ? [Number(data.humidityRange[0]), Number(data.humidityRange[1])]
              : undefined,
          confidenceScore:
            typeof data.confidenceScore === "number" ? data.confidenceScore : undefined,
          buildingPhysics: data.buildingPhysics ?? buildingPhysics,
          weatherBaseline7d: data.weatherBaseline7d ?? weatherBaseline7d,
          hotspotFindings: Array.isArray(data.hotspotFindings)
            ? data.hotspotFindings
            : undefined,
        });
        setIsReinspecting(false);
        setMode("done");
      } catch {
        setError("Erreur d'analyse des images. Réessayez.");
        setMode("idle");
      }
    },
    [buildingPhysics, onComplete, solarOrientation, weatherBaseline7d]
  );

  const commitHotspotFrame = useCallback(
    (slotIndex: HotspotIndex, frame: CapturedFrame, fromLiveCamera: boolean) => {
      const next: [CapturedFrame | null, CapturedFrame | null, CapturedFrame | null] = [
        hotspotFramesRef.current[0],
        hotspotFramesRef.current[1],
        hotspotFramesRef.current[2],
      ];
      next[slotIndex] = frame;
      hotspotFramesRef.current = next;
      setHotspotFrames(next);
      setError(null);

      const nextEmpty = next.findIndex((f) => f === null);
      if (nextEmpty === -1 && next[0] && next[1] && next[2]) {
        const completed: [CapturedFrame, CapturedFrame, CapturedFrame] = [
          next[0],
          next[1],
          next[2],
        ];
        if (fromLiveCamera) {
          window.setTimeout(() => {
            stopCameraResources();
            void analyzeHotspotFrames(completed);
          }, 180);
        } else {
          stopCameraResources();
          void analyzeHotspotFrames(completed);
        }
        return;
      }

      if (nextEmpty !== -1) {
        setActiveHotspotIndex(nextEmpty as HotspotIndex);
      }
    },
    [analyzeHotspotFrames, stopCameraResources]
  );

  const startHotspotCamera = async (targetIndex?: HotspotIndex) => {
    setError(null);
    stopCameraResources();

    const firstEmpty = hotspotFramesRef.current.findIndex((f) => f === null);
    const resolvedIdx: HotspotIndex =
      targetIndex !== undefined
        ? targetIndex
        : firstEmpty !== -1
        ? (firstEmpty as HotspotIndex)
        : activeHotspotIndex;

    setActiveHotspotIndex(resolvedIdx);

    if (!navigator.mediaDevices?.getUserMedia) {
      setError("Caméra indisponible. Utilisez « Importer une photo » pour chaque point.");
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

      const videoTrack = stream.getVideoTracks()[0];
      if (videoTrack && typeof videoTrack.getCapabilities === "function") {
        try {
          const caps = videoTrack.getCapabilities() as TorchCapabilities;
          setTorchSupported(Boolean(caps?.torch));
        } catch {
          setTorchSupported(false);
        }
      } else {
        setTorchSupported(false);
      }
      setTorchOn(false);
      setMode("hotspot-camera");

      const video = await waitForVideoElement();
      if (!video || !streamRef.current) {
        stopCameraResources();
        setMode("idle");
        setError("Initialisation caméra impossible. Utilisez « Importer une photo ».");
        return;
      }

      video.srcObject = streamRef.current;
      try {
        await video.play();
      } catch {
        // autoplay handled via muted + playsInline
      }
    } catch {
      stopCameraResources();
      setMode("idle");
      setError("Accès caméra refusé. Utilisez « Importer une photo » pour chaque point.");
    }
  };

  const toggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track || !torchSupported) return;
    const next = !torchOn;
    try {
      const constraint: TorchConstraintSet = { torch: next };
      await track.applyConstraints({
        advanced: [constraint],
      });
      triggerHaptic("tap");
      setTorchOn(next);
    } catch {
      setTorchSupported(false);
      setTorchOn(false);
    }
  };

  const handleHotspotShutter = () => {
    if (!videoRef.current) return;
    const spec = HOTSPOTS[activeHotspotIndex];
    const frame = captureVideoFrame(videoRef.current, activeHotspotIndex, spec.zone);
    if (!frame) {
      setError(
        "Image trop sombre ou mise au point en cours. Activez la lampe ou réessayez."
      );
      return;
    }

    triggerHaptic("capture");
    setShutterFlash(true);
    setBracketLocked(true);
    window.setTimeout(() => setShutterFlash(false), 140);
    window.setTimeout(() => setBracketLocked(false), 280);
    commitHotspotFrame(activeHotspotIndex, frame, true);
  };

  const openPhotoFallbackForSlot = (slotIndex: HotspotIndex) => {
    photoUploadSlotRef.current = slotIndex;
    setActiveHotspotIndex(slotIndex);
    hotspotPhotoInputRef.current?.click();
  };

  const handleHotspotPhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    const slotIndex = photoUploadSlotRef.current;
    const frame = await captureImageFile(file, slotIndex);
    if (!frame) {
      setError("Photo illisible ou trop sombre. Choisissez une image nette de la zone.");
      return;
    }

    triggerHaptic("capture");
    commitHotspotFrame(slotIndex, frame, false);
  };

  const handleRetakeHotspot = (slotIndex: HotspotIndex, openCameraNow: boolean) => {
    setError(null);
    setActiveHotspotIndex(slotIndex);
    if (openCameraNow) {
      void startHotspotCamera(slotIndex);
    } else {
      const next: [CapturedFrame | null, CapturedFrame | null, CapturedFrame | null] = [
        hotspotFramesRef.current[0],
        hotspotFramesRef.current[1],
        hotspotFramesRef.current[2],
      ];
      next[slotIndex] = null;
      hotspotFramesRef.current = next;
      setHotspotFrames(next);
      setIsReinspecting(true);
      setMode("idle");
    }
  };

  const startLive360Scan = async () => {
    setError(null);
    stopCameraResources();
    finishingRef.current = false;
    accumulatedYawRef.current = 0;
    lastYawRef.current = null;
    gyroActiveRef.current = false;
    captured360Ref.current = [];
    setCaptured360Frames([]);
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
      setError("Caméra indisponible. Importez une vidéo 360° ou des photos.");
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
      setMode("camera-360");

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
          captured360Ref.current.length < targetCount &&
          now - lastCaptureAttemptAt > 180
        ) {
          lastCaptureAttemptAt = now;
          const sectorIdx = captured360Ref.current.length;
          const frame = captureVideoFrame(videoRef.current, sectorIdx);
          if (frame) {
            captured360Ref.current = [...captured360Ref.current, frame];
            setCaptured360Frames(captured360Ref.current);
          }
        }

        const sweepComplete = pct >= 100;
        const timedOutWaiting = sweepComplete && elapsed > FALLBACK_SWEEP_MS + 3500;

        if (
          (sweepComplete && captured360Ref.current.length >= TOTAL_SECTORS) ||
          timedOutWaiting
        ) {
          finishingRef.current = true;

          if (
            videoRef.current &&
            captured360Ref.current.length < TOTAL_SECTORS &&
            videoRef.current.readyState >= 2
          ) {
            const extra = captureVideoFrame(videoRef.current, captured360Ref.current.length);
            if (extra) {
              captured360Ref.current = [...captured360Ref.current, extra];
              setCaptured360Frames(captured360Ref.current);
            }
          }

          const finalFrames = captured360Ref.current.slice(0, TOTAL_SECTORS);
          stopCameraResources();

          if (finalFrames.length === 0) {
            setError("Aucune image nette capturée (flux noir). Vérifiez l'éclairage et réessayez.");
            setMode("idle");
            return;
          }

          void analyze360Frames(finalFrames);
          return;
        }

        rafRef.current = requestAnimationFrame(tick);
      };

      rafRef.current = requestAnimationFrame(tick);
    } catch {
      stopCameraResources();
      setMode("idle");
      setError("Accès caméra refusé. Importez une vidéo 360° ou des photos.");
    }
  };

  const cancelCameraScan = () => {
    finishingRef.current = true;
    stopCameraResources();
    setMode(result && !isReinspecting ? "done" : "idle");
    setProgress(0);
  };

  const handleVideoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setError(null);
    setAnalysisKind("360");
    setMode("extracting");
    setProgress(0);
    setCaptured360Frames([]);

    const objectUrl = URL.createObjectURL(file);
    let tempVideo: HTMLVideoElement | null = null;

    try {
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
        const timeout = window.setTimeout(
          () => reject(new Error("Délai de chargement dépassé")),
          12000
        );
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

      try {
        await video.play();
        await new Promise((r) => window.setTimeout(r, 120));
        video.pause();
      } catch {
        // Proceed with seeked extraction
      }

      const duration = Number.isFinite(video.duration) && video.duration > 0.3 ? video.duration : 3;
      const extracted: CapturedFrame[] = [];

      const seekAndCapture = async (
        targetTime: number,
        sectorIdx: number
      ): Promise<CapturedFrame | null> => {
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
        if (!frame) {
          frame = await seekAndCapture(baseTime + 0.25, i);
        }
        if (!frame) {
          frame = await seekAndCapture(Math.max(0.1, baseTime - 0.25), i);
        }

        if (frame) {
          extracted.push(frame);
          setCaptured360Frames([...extracted]);
        }
        setProgress(Math.round(((i + 1) / TOTAL_SECTORS) * 100));
      }

      if (extracted.length === 0) {
        setError(
          "Aucune image nette extraite de la vidéo (images noires). Filmez dans une pièce éclairée et réessayez."
        );
        setMode("idle");
        return;
      }

      await analyze360Frames(extracted);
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

  const resetForReinspection = () => {
    setError(null);
    hotspotFramesRef.current = [null, null, null];
    setHotspotFrames([null, null, null]);
    setActiveHotspotIndex(0);
    setCaptured360Frames([]);
    setIsReinspecting(true);
    setMode("idle");
  };

  const ringRadius = 46;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = ringCircumference * (1 - progress / 100);

  const capturedHotspotCount = hotspotFrames.filter(Boolean).length;
  const allHotspotsReady = Boolean(hotspotFrames[0] && hotspotFrames[1] && hotspotFrames[2]);
  const currentHotspot = HOTSPOTS[activeHotspotIndex];

  const isCameraMode = mode === "hotspot-camera" || mode === "camera-360";
  const isProcessing = mode === "extracting" || mode === "analyzing";
  const showHeroOrProcessing = !isCameraMode && (isProcessing || !result || isReinspecting);
  const showResults = !isCameraMode && !isProcessing && Boolean(result) && !isReinspecting;

  return (
    <div className="flex flex-col gap-4">
      {/* Shared Hidden Photo Input Fallback for Any Hotspot Slot */}
      <input
        ref={hotspotPhotoInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={handleHotspotPhotoUpload}
        disabled={isProcessing}
        className="hidden"
      />

      {/* Building Physics Quick-Calibrator (shown before capture) */}
      {showHeroOrProcessing && !isProcessing && (
        <StepChrome delay={0.02}>
          <div className="hp-glass rounded-2xl p-3">
            <div className="mb-2.5 flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#465568] dark:text-white/80">
                <Building2 className="h-3.5 w-3.5 text-[#10B981]" strokeWidth={2} />
                <span>Physique du logement</span>
              </div>
              <span className="tabular-nums rounded-full border border-[#CBD5E1] bg-[#F4F4F4] px-2 py-0.5 text-[10px] font-medium text-[#5D6A7B] dark:border-white/[0.12] dark:bg-white/[0.06] dark:text-white/65">
                7j · {weatherBaseline7d.avgHumidity7d}% HR · {solarOrientation.split(" ")[0]}
              </span>
            </div>

            <div className="space-y-2">
              {/* Étage */}
              <div className="flex flex-col gap-1">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-[#7B8796] dark:text-white/45">
                  Étage
                </span>
                <div
                  className="grid grid-cols-3 gap-1 rounded-full border border-[#CBD5E1] bg-[#F4F4F4]/90 p-0.5 dark:border-white/[0.10] dark:bg-white/[0.04]"
                  role="group"
                  aria-label="Étage du logement"
                >
                  {FLOOR_OPTIONS.map((opt) => {
                    const active = buildingPhysics.floor === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        aria-pressed={active}
                        onClick={() => {
                          triggerHaptic("tap");
                          onChangeBuildingPhysics({
                            ...buildingPhysics,
                            floor: opt.value,
                          });
                        }}
                        className={`relative h-8 rounded-full px-2 text-[11px] font-semibold transition-colors active:scale-[0.98] ${
                          active
                            ? "text-white dark:text-[#0F141B]"
                            : "text-[#465568] hover:text-[#2B3645] dark:text-white/75 dark:hover:text-white"
                        }`}
                      >
                        {active && (
                          <motion.span
                            layoutId="physics-floor-pill"
                            transition={reducedMotion ? { duration: 0 } : PHYSICS_PILL_SPRING}
                            className="absolute inset-0 rounded-full bg-[#465568] shadow-[0_4px_12px_rgba(70,85,104,0.25)] dark:bg-white dark:shadow-none"
                          />
                        )}
                        <span className="relative z-10">{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Ventilation */}
              <div className="flex flex-col gap-1">
                <span className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-[#7B8796] dark:text-white/45">
                  <Wind className="h-3 w-3" strokeWidth={2} />
                  <span>Ventilation</span>
                </span>
                <div
                  className="grid grid-cols-2 gap-1 rounded-full border border-[#CBD5E1] bg-[#F4F4F4]/90 p-0.5 dark:border-white/[0.10] dark:bg-white/[0.04]"
                  role="group"
                  aria-label="Ventilation du logement"
                >
                  {VENTILATION_OPTIONS.map((opt) => {
                    const active = buildingPhysics.ventilation === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        aria-pressed={active}
                        onClick={() => {
                          triggerHaptic("tap");
                          onChangeBuildingPhysics({
                            ...buildingPhysics,
                            ventilation: opt.value,
                          });
                        }}
                        className={`relative h-8 rounded-full px-2.5 text-[11px] font-semibold transition-colors active:scale-[0.98] ${
                          active
                            ? "text-white dark:text-[#0F141B]"
                            : "text-[#465568] hover:text-[#2B3645] dark:text-white/75 dark:hover:text-white"
                        }`}
                      >
                        {active && (
                          <motion.span
                            layoutId="physics-vent-pill"
                            transition={reducedMotion ? { duration: 0 } : PHYSICS_PILL_SPRING}
                            className="absolute inset-0 rounded-full bg-[#465568] shadow-[0_4px_12px_rgba(70,85,104,0.25)] dark:bg-white dark:shadow-none"
                          />
                        )}
                        <span className="relative z-10">{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </StepChrome>
      )}

      {/* Branch 1: Live Guided 3-Hotspot Camera Viewfinder with AR Framing HUD */}
      {mode === "hotspot-camera" && (
        <div className="relative overflow-hidden rounded-3xl border border-[#CBD5E1] bg-black dark:border-white/[0.14]">
          <video
            ref={videoRef}
            playsInline
            muted
            autoPlay
            className="h-[390px] w-full object-cover"
          />

          {/* Subtle Animated Horizontal Scanline Sweep across Live Frame */}
          {!reducedMotion && (
            <div className="pointer-events-none absolute inset-x-0 top-14 bottom-28 z-10 overflow-hidden">
              <motion.div
                aria-hidden="true"
                initial={{ y: 0, opacity: 0.35 }}
                animate={{ y: [0, 210, 0], opacity: [0.3, 0.85, 0.3] }}
                transition={{ duration: 2.8, repeat: Infinity, ease: "easeInOut" }}
                className="h-[2px] w-full bg-gradient-to-r from-transparent via-[#10B981]/85 to-transparent shadow-[0_0_16px_rgba(16,185,129,0.75)]"
              />
            </div>
          )}

          {/* Crisp 140ms White Shutter Flash Overlay */}
          {shutterFlash && (
            <div className="pointer-events-none absolute inset-0 z-30 bg-white/85" />
          )}

          {/* High-contrast Dark Camera AR HUD */}
          <div className="pointer-events-none absolute inset-0 z-20 flex flex-col justify-between bg-gradient-to-b from-black/75 via-transparent to-black/85 p-3.5">
            {/* Top HUD Row + Floating Zone Instruction Pill */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ScanSensorOrb size="sm" tone="obsidian" forceDarkHud pulse>
                    <Camera className="h-3.5 w-3.5" strokeWidth={1.9} />
                  </ScanSensorOrb>
                  <ScanHeroPill
                    as="div"
                    variant="glass"
                    forceDarkHud
                    impulseKey={`step-4-hotspot-${activeHotspotIndex}`}
                    className="inline-flex h-8 px-3 text-[11px] font-semibold"
                  >
                    <span className="h-1.5 w-1.5 rounded-full bg-[#10B981]" />
                    <span className="tabular-nums">
                      Point {activeHotspotIndex + 1}/3 · {currentHotspot.shortLabel}
                    </span>
                  </ScanHeroPill>
                </div>

                <div className="pointer-events-auto flex items-center gap-1.5">
                  {torchSupported && (
                    <button
                      type="button"
                      onClick={toggleTorch}
                      aria-label={torchOn ? "Désactiver la lampe torche" : "Activer la lampe torche"}
                      className={`flex h-9 w-9 items-center justify-center rounded-full border backdrop-blur-xl transition ${
                        torchOn
                          ? "border-[#10B981]/70 bg-[#10B981]/25 text-[#34D399]"
                          : "border-white/[0.18] bg-black/50 text-white hover:bg-black/70"
                      }`}
                    >
                      {torchOn ? (
                        <Flashlight className="h-4 w-4" strokeWidth={1.9} />
                      ) : (
                        <FlashlightOff className="h-4 w-4" strokeWidth={1.9} />
                      )}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={cancelCameraScan}
                    aria-label="Fermer la caméra"
                    className="flex h-9 w-9 items-center justify-center rounded-full border border-white/[0.18] bg-black/50 text-white backdrop-blur-xl hover:bg-black/70"
                  >
                    <X className="h-4 w-4" strokeWidth={1.75} />
                  </button>
                </div>
              </div>

              {/* Floating Top Zone Instruction Pill */}
              <div className="flex justify-center">
                <div className="inline-flex max-w-full flex-col items-center rounded-2xl border border-white/[0.18] bg-black/65 px-3.5 py-1.5 text-center backdrop-blur-xl">
                  <span className="text-[11px] font-semibold text-white">
                    {activeHotspotIndex + 1}/3 · {currentHotspot.cameraPrompt}
                  </span>
                  <span className="text-[10px] text-white/70">{currentHotspot.subtitle}</span>
                </div>
              </div>
            </div>

            {/* Center Animated AR Framing Corner Brackets ([ ]) that Pulse/Lock on Capture */}
            <div className="flex items-center justify-center">
              <motion.div
                animate={
                  bracketLocked
                    ? { scale: 0.9, opacity: 1 }
                    : reducedMotion
                    ? { scale: 1, opacity: 0.95 }
                    : { scale: [1, 1.025, 1], opacity: [0.88, 1, 0.88] }
                }
                transition={
                  bracketLocked
                    ? { type: "spring", stiffness: 520, damping: 24 }
                    : { duration: 2.2, repeat: Infinity, ease: "easeInOut" }
                }
                className="relative h-32 w-52"
              >
                <span
                  className={`absolute left-0 top-0 h-6 w-6 rounded-tl-xl border-l-[2.5px] border-t-[2.5px] transition-colors ${
                    bracketLocked
                      ? "border-[#10B981] drop-shadow-[0_0_8px_rgba(16,185,129,0.9)]"
                      : "border-white/95"
                  }`}
                />
                <span
                  className={`absolute right-0 top-0 h-6 w-6 rounded-tr-xl border-r-[2.5px] border-t-[2.5px] transition-colors ${
                    bracketLocked
                      ? "border-[#10B981] drop-shadow-[0_0_8px_rgba(16,185,129,0.9)]"
                      : "border-white/95"
                  }`}
                />
                <span
                  className={`absolute bottom-0 left-0 h-6 w-6 rounded-bl-xl border-b-[2.5px] border-l-[2.5px] transition-colors ${
                    bracketLocked
                      ? "border-[#10B981] drop-shadow-[0_0_8px_rgba(16,185,129,0.9)]"
                      : "border-white/95"
                  }`}
                />
                <span
                  className={`absolute bottom-0 right-0 h-6 w-6 rounded-br-xl border-b-[2.5px] border-r-[2.5px] transition-colors ${
                    bracketLocked
                      ? "border-[#10B981] drop-shadow-[0_0_8px_rgba(16,185,129,0.9)]"
                      : "border-white/95"
                  }`}
                />
                {/* Subtle center focus dot */}
                <span
                  className={`absolute left-1/2 top-1/2 h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full transition-transform ${
                    bracketLocked
                      ? "scale-125 bg-[#10B981] shadow-[0_0_10px_#10B981]"
                      : "bg-white/60"
                  }`}
                />
              </motion.div>
            </div>

            {/* Bottom HUD: 3-Slot Thumbnail Progress Bar + Shutter Controls */}
            <div className="pointer-events-auto space-y-2.5">
              <div className="grid grid-cols-3 gap-1.5">
                {HOTSPOTS.map((spec, idx) => {
                  const slotIdx = idx as HotspotIndex;
                  const captured = hotspotFrames[slotIdx];
                  const isActive = activeHotspotIndex === slotIdx;
                  return (
                    <button
                      key={spec.zone}
                      type="button"
                      onClick={() => {
                        triggerHaptic("tap");
                        setActiveHotspotIndex(slotIdx);
                      }}
                      className={`relative h-12 overflow-hidden rounded-xl border text-left transition ${
                        isActive
                          ? "border-[#10B981] ring-1 ring-[#10B981]/60"
                          : captured
                          ? "border-white/30"
                          : "border-white/15 bg-black/50"
                      }`}
                    >
                      {captured ? (
                        <>
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={captured.previewUrl}
                            alt={spec.title}
                            className="h-full w-full object-cover"
                          />
                          <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-transparent" />
                          <span className="absolute right-1 top-1 flex h-4 w-4 items-center justify-center rounded-full bg-[#10B981] text-[#0F141B]">
                            <Check className="h-2.5 w-2.5" strokeWidth={2.8} />
                          </span>
                        </>
                      ) : (
                        <div className="flex h-full items-center justify-center">
                          <span className="tabular-nums text-[10px] font-semibold text-white/60">
                            {idx + 1}/3
                          </span>
                        </div>
                      )}
                      <span className="absolute bottom-0.5 left-1.5 right-1 truncate text-[9px] font-semibold text-white">
                        {spec.shortLabel}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center justify-between px-2">
                <button
                  type="button"
                  onClick={() => openPhotoFallbackForSlot(activeHotspotIndex)}
                  aria-label="Importer une photo pour ce point"
                  className="flex h-10 items-center gap-1.5 rounded-full border border-white/[0.18] bg-black/55 px-3 text-[11px] font-medium text-white backdrop-blur-xl hover:bg-black/75"
                >
                  <ImagePlus className="h-3.5 w-3.5" strokeWidth={1.85} />
                  <span>Photo</span>
                </button>

                <button
                  type="button"
                  onClick={handleHotspotShutter}
                  aria-label={`Capturer le point ${activeHotspotIndex + 1} sur 3`}
                  className="flex h-14 w-14 items-center justify-center rounded-full border-[3px] border-white bg-white/15 p-1 shadow-[0_6px_22px_rgba(0,0,0,0.45)] transition active:scale-90"
                >
                  <span className="h-full w-full rounded-full bg-white" />
                </button>

                <div className="tabular-nums flex h-10 min-w-[74px] items-center justify-center rounded-full border border-white/[0.16] bg-black/55 px-3 text-[11px] font-semibold text-white backdrop-blur-xl">
                  {capturedHotspotCount}/3
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Branch 2: Secondary Live Camera AR 360° View */}
      {mode === "camera-360" && (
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
                const done = idx < captured360Frames.length;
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

      {/* Branch 3: Guided 3-Hotspot Hero / Extraction / Analyzing */}
      {showHeroOrProcessing && (
        <div className="flex flex-col items-center gap-3.5 py-1 text-center">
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
                <Camera className="h-3.5 w-3.5" strokeWidth={2} />
              </span>
            </OrbitPopIcon>

            <ScanSensorOrb
              size="lg"
              tone={isProcessing ? "emerald" : "glass"}
              pulse={isProcessing}
            >
              {isProcessing ? (
                <Loader2 className="h-7 w-7 animate-spin" strokeWidth={1.75} />
              ) : (
                <Camera className="h-7 w-7" strokeWidth={1.75} />
              )}
            </ScanSensorOrb>
          </div>

          <div className="flex w-full flex-col items-center">
            <div className="flex justify-center">
              <ScanHeroPill
                as="div"
                variant="glass"
                impulseKey={`step-4-${mode}-${activeHotspotIndex}`}
                className="inline-flex h-8 px-3.5 text-xs font-semibold"
              >
                <span className="h-1.5 w-1.5 rounded-full bg-[#10B981]" />
                <span>
                  {mode === "extracting"
                    ? `Extraction 360° (${progress}%)...`
                    : mode === "analyzing"
                    ? analysisKind === "hotspots"
                      ? "Analyse IA des 3 zones critiques..."
                      : "Analyse IA Gemini en cours..."
                    : `Scan guidé · Point ${activeHotspotIndex + 1}/3`}
                </span>
              </ScanHeroPill>
            </div>

            {mode === "analyzing" && (
              <StepChrome delay={0.03} className="mt-3 w-full">
                <div className="hp-glass rounded-2xl px-3.5 py-3.5 text-left">
                  <div className="mb-3 flex items-center gap-3">
                    <AiOrb size="md" active tone="emerald" />
                    <div className="min-w-0 flex-1">
                      <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#059669] dark:text-[#34D399]">
                        Moteur IA Multi-Signaux
                      </div>
                      <div className="mt-0.5 text-xs font-semibold text-[#2B3645] dark:text-white">
                        {ANALYSIS_STAGES[Math.min(analysisStage, ANALYSIS_STAGES.length - 1)]}...
                      </div>
                      <div className="mt-0.5 text-[10px] text-[#5D6A7B] dark:text-slate-400">
                        Fusion météo 7j → Analyse 3 zones → Calibration OMS
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-1.5">
                    {ANALYSIS_STAGES.map((stageLabel, idx) => {
                      const isDone = idx < analysisStage;
                      const isCurrent = idx === analysisStage;
                      return (
                        <div key={stageLabel} className="flex min-w-0 flex-1 items-center gap-1.5">
                          <div
                            className={`flex w-full flex-col items-center gap-1.5 rounded-xl border px-2 py-2 text-center transition-all ${
                              isCurrent
                                ? "border-[#10B981]/50 bg-[#10B981]/10 text-[#2B3645] dark:border-[#10B981]/45 dark:bg-[#10B981]/12 dark:text-white"
                                : isDone
                                ? "border-[#CBD5E1] bg-white text-[#465568] dark:border-white/[0.12] dark:bg-white/[0.06] dark:text-white/85"
                                : "border-[#E4E7EC] bg-[#F9FAFC]/70 text-[#7B8796] dark:border-white/[0.06] dark:bg-white/[0.02] dark:text-white/40"
                            }`}
                          >
                            <span
                              className={`flex h-5 w-5 items-center justify-center rounded-full ${
                                isDone
                                  ? "bg-[#10B981] text-white"
                                  : isCurrent
                                  ? "bg-[#10B981]/20 text-[#059669] dark:text-[#10B981]"
                                  : "bg-[#E2E8F0] text-[#7B8796] dark:bg-white/[0.08] dark:text-white/35"
                              }`}
                            >
                              {isDone ? (
                                <Check className="h-3 w-3" strokeWidth={2.6} />
                              ) : isCurrent ? (
                                <Loader2 className="h-3 w-3 animate-spin" strokeWidth={2.2} />
                              ) : (
                                <span className="h-1.5 w-1.5 rounded-full bg-current" />
                              )}
                            </span>
                            <span className="text-[10px] font-semibold leading-tight">
                              {stageLabel}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </StepChrome>
            )}

            {!isProcessing && (
              <StepChrome delay={0.04} className="mt-2.5 w-full">
                <div className="rounded-2xl border border-[#CBD5E1] bg-white px-3.5 py-2.5 text-left shadow-[0_6px_18px_rgba(70,85,104,0.05)] dark:border-white/[0.10] dark:bg-white/[0.05] dark:shadow-none">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-[#059669] dark:text-[#10B981]">
                      Zone {activeHotspotIndex + 1}/3 à photographier
                    </span>
                    <span className="tabular-nums text-[10px] font-semibold text-[#7B8796] dark:text-white/45">
                      {capturedHotspotCount}/3 capturé{capturedHotspotCount > 1 ? "s" : ""}
                    </span>
                  </div>
                  <div className="mt-0.5 text-sm font-semibold text-[#2B3645] dark:text-white">
                    {currentHotspot.title}
                  </div>
                  <div className="text-[11px] text-[#5D6A7B] dark:text-white/60">
                    {currentHotspot.subtitle}
                  </div>
                </div>
              </StepChrome>
            )}
          </div>
        </div>
      )}

      {/* 3-Slot Guided Hotspot Thumbnail Progress Bar (1/3, 2/3, 3/3) */}
      {!isCameraMode && (!showResults || capturedHotspotCount > 0) && (
        <StepChrome delay={0.06} className="space-y-1.5">
          <div className="flex items-center justify-between px-0.5 text-[11px] text-[#5D6A7B] dark:text-white/55">
            <span className="font-medium">Zones d&apos;humidité critiques</span>
            <span className="font-semibold text-[#465568] dark:text-white/80">
              {capturedHotspotCount}/3
            </span>
          </div>

          <div className="grid grid-cols-3 gap-2">
            {HOTSPOTS.map((spec, idx) => {
              const slotIdx = idx as HotspotIndex;
              const captured = hotspotFrames[slotIdx];
              const isSelected = activeHotspotIndex === slotIdx && !showResults;

              return (
                <div
                  key={spec.zone}
                  className={`relative overflow-hidden rounded-2xl border transition ${
                    isSelected
                      ? "border-[#465568] bg-white shadow-[0_6px_16px_rgba(70,85,104,0.12)] dark:border-white/70 dark:bg-white/[0.08] dark:shadow-none"
                      : captured
                      ? "border-[#10B981]/50 bg-white dark:border-[#10B981]/45 dark:bg-[#141B24]"
                      : "border-dashed border-[#CBD5E1] bg-white/70 dark:border-white/[0.15] dark:bg-white/[0.03]"
                  }`}
                >
                  {captured ? (
                    <div className="relative h-[76px] w-full">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={captured.previewUrl}
                        alt={spec.title}
                        className="h-full w-full object-cover"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/15 to-transparent" />
                      <span className="absolute left-1.5 top-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-[#10B981] text-[#0F141B]">
                        <Check className="h-2.5 w-2.5" strokeWidth={2.8} />
                      </span>
                      {!isProcessing && (
                        <button
                          type="button"
                          onClick={() => handleRetakeHotspot(slotIdx, false)}
                          aria-label={`Reprendre ${spec.shortLabel}`}
                          title="Reprendre"
                          className="absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full border border-white/25 bg-black/60 text-white backdrop-blur-md transition hover:bg-black/80 active:scale-95"
                        >
                          <RefreshCw className="h-3 w-3" strokeWidth={2} />
                        </button>
                      )}
                      <div className="absolute bottom-1 left-1.5 right-1.5 flex items-center justify-between text-[10px] font-semibold text-white">
                        <span className="truncate">{spec.shortLabel}</span>
                        <span className="text-[9px] text-white/80">{idx + 1}/3</span>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={isProcessing}
                      onClick={() => setActiveHotspotIndex(slotIdx)}
                      className="flex h-[76px] w-full flex-col items-center justify-center gap-1 px-1.5 text-center transition hover:bg-[#ECEFF3]/60 disabled:opacity-50 dark:hover:bg-white/[0.06]"
                    >
                      <span
                        className={`flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-bold ${
                          isSelected
                            ? "bg-[#465568] text-white dark:bg-white dark:text-[#0F141B]"
                            : "bg-[#E2E8F0] text-[#465568] dark:bg-white/[0.10] dark:text-white/70"
                        }`}
                      >
                        {idx + 1}
                      </span>
                      <span className="line-clamp-1 text-[11px] font-semibold text-[#2B3645] dark:text-white/85">
                        {spec.shortLabel}
                      </span>
                      <span className="text-[9px] text-[#7B8796] dark:text-white/45">
                        {idx + 1}/3
                      </span>
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </StepChrome>
      )}

      {/* Secondary 360° Keyframes Preview Strip (only when 360°/Video mode captured frames) */}
      {captured360Frames.length > 0 && !isCameraMode && capturedHotspotCount === 0 && (
        <StepChrome delay={0.06} className="space-y-1.5">
          <div className="text-center text-[11px] text-[#5D6A7B] dark:text-white/45">
            {captured360Frames.length} vue{captured360Frames.length > 1 ? "s" : ""} 360° capturée
            {captured360Frames.length > 1 ? "s" : ""}
          </div>
          <div className="grid grid-cols-4 gap-2">
            {captured360Frames.map((f) => (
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

      {/* Branch 4: Results View */}
      {showResults && result && (
        <div className="space-y-4">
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
                {result.engine === "gemini" && (
                  <span className="h-1.5 w-1.5 rounded-full bg-[#10B981]" />
                )}
                <span>{result.engine === "gemini" ? "IA Gemini Active" : "Moteur OMS"}</span>
              </ScanHeroPill>
            </div>
          </div>

          <StepChrome delay={0.06} className="space-y-3.5">
            <div className="grid grid-cols-3 text-center">
              <div>
                <div className="text-lg font-semibold text-[#465568] dark:text-white">
                  {result.humidityRange
                    ? `${result.humidityRange[0]}–${result.humidityRange[1]}%`
                    : `${result.humidityRisk}%`}
                </div>
                <div className="mt-0.5 text-[11px] text-[#5D6A7B] dark:text-white/45">Humidité</div>
              </div>
              <div>
                <div className="text-lg font-semibold text-[#465568] dark:text-white">
                  {result.moldDetected ? "Oui" : "Non"}
                </div>
                <div className="mt-0.5 text-[11px] text-[#5D6A7B] dark:text-white/45">
                  Moisissure
                </div>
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

      {/* Primary Guided 3-Hotspot Actions & Secondary 360°/Video Options */}
      {!isCameraMode && (
        <StepChrome delay={0.08} className="flex flex-col gap-2">
          {showResults ? (
            <button
              type="button"
              onClick={resetForReinspection}
              className="flex h-12 w-full items-center justify-center gap-2 rounded-full border border-[#CBD5E1] bg-white px-5 text-xs font-semibold text-[#465568] transition hover:bg-[#ECEFF3] active:scale-[0.99] dark:border-white/[0.14] dark:bg-white/[0.08] dark:text-white dark:backdrop-blur-xl dark:hover:bg-white/[0.14]"
            >
              <RefreshCw className="h-4 w-4" strokeWidth={1.75} />
              <span>Refaire l&apos;inspection murale</span>
            </button>
          ) : (
            <>
              {allHotspotsReady && hotspotFrames[0] && hotspotFrames[1] && hotspotFrames[2] ? (
                <button
                  type="button"
                  onClick={() =>
                    void analyzeHotspotFrames([
                      hotspotFrames[0]!,
                      hotspotFrames[1]!,
                      hotspotFrames[2]!,
                    ])
                  }
                  disabled={isProcessing}
                  className="flex h-[52px] w-full items-center justify-center gap-2 rounded-full bg-[#465568] px-6 text-[15px] font-semibold text-white shadow-[0_10px_28px_rgba(70,85,104,0.24)] transition hover:bg-[#374454] active:scale-[0.99] disabled:opacity-50 dark:bg-white dark:text-[#0F141B] dark:shadow-none dark:hover:bg-white/90"
                >
                  <Sparkles className="h-4 w-4" strokeWidth={1.85} />
                  <span>Analyser les 3 zones</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void startHotspotCamera(activeHotspotIndex)}
                  disabled={isProcessing}
                  className="flex h-[52px] w-full items-center justify-center gap-2 rounded-full bg-[#465568] px-6 text-[15px] font-semibold text-white shadow-[0_10px_28px_rgba(70,85,104,0.24)] transition hover:bg-[#374454] active:scale-[0.99] disabled:opacity-50 dark:bg-white dark:text-[#0F141B] dark:shadow-none dark:hover:bg-white/90"
                >
                  <Camera className="h-4 w-4" strokeWidth={1.85} />
                  <span>
                    Photographier · {activeHotspotIndex + 1}/3 ({currentHotspot.shortLabel})
                  </span>
                </button>
              )}

              {/* Photo input fallback for current hotspot */}
              <button
                type="button"
                onClick={() => openPhotoFallbackForSlot(activeHotspotIndex)}
                disabled={isProcessing}
                className="flex h-11 w-full items-center justify-center gap-2 rounded-full border border-[#CBD5E1] bg-white px-5 text-xs font-semibold text-[#465568] transition hover:bg-[#ECEFF3] active:scale-[0.99] disabled:opacity-50 dark:border-white/[0.14] dark:bg-white/[0.08] dark:text-white dark:backdrop-blur-xl dark:hover:bg-white/[0.14]"
              >
                <ImagePlus className="h-4 w-4" strokeWidth={1.75} />
                <span>
                  Importer une photo ({activeHotspotIndex + 1}/3 · {currentHotspot.shortLabel})
                </span>
              </button>

              {/* Secondary Option: Video / 360° Sweep */}
              <div className="pt-1">
                <div className="mb-1.5 text-center text-[10px] font-medium uppercase tracking-wider text-[#7B8796] dark:text-white/40">
                  Mode secondaire (360°)
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={startLive360Scan}
                    disabled={isProcessing}
                    className="flex h-10 items-center justify-center gap-1.5 rounded-full border border-[#CBD5E1] bg-white/80 px-3 text-[11px] font-semibold text-[#465568] transition hover:bg-[#ECEFF3] disabled:opacity-50 dark:border-white/[0.12] dark:bg-white/[0.05] dark:text-white/80 dark:hover:bg-white/[0.10]"
                  >
                    <RotateCw className="h-3.5 w-3.5" strokeWidth={1.75} />
                    <span>Balayage 360°</span>
                  </button>

                  <label className="flex h-10 cursor-pointer items-center justify-center gap-1.5 rounded-full border border-[#CBD5E1] bg-white/80 px-3 text-[11px] font-semibold text-[#465568] transition hover:bg-[#ECEFF3] dark:border-white/[0.12] dark:bg-white/[0.05] dark:text-white/80 dark:hover:bg-white/[0.10]">
                    <Video className="h-3.5 w-3.5" strokeWidth={1.75} />
                    <span>Vidéo 360°</span>
                    <input
                      type="file"
                      accept="video/*"
                      capture="environment"
                      onChange={handleVideoUpload}
                      disabled={isProcessing}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>
            </>
          )}
        </StepChrome>
      )}
    </div>
  );
}
