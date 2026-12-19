"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import { Volume2, Loader2, Hand, Mic, Check } from "lucide-react";
import { AcousticAnalysis } from "@/lib/types";
import { triggerHaptic } from "@/lib/haptics";
import {
  computeAcousticStats,
  computeAWeightedDba,
  estimateRt60Ms,
} from "@/lib/physics";
import {
  OrbitPopIcon,
  ScanHeroPill,
  ScanSensorOrb,
  StepChrome,
} from "@/components/ScanMotion";
import { useTheme } from "@/components/ThemeProvider";

interface Props {
  result: AcousticAnalysis | null;
  onComplete: (res: AcousticAnalysis) => void;
}

function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

function drawRoundedBar(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  c.beginPath();
  c.moveTo(x + radius, y);
  c.lineTo(x + w - radius, y);
  c.quadraticCurveTo(x + w, y, x + w, y + radius);
  c.lineTo(x + w, y + h);
  c.lineTo(x, y + h);
  c.lineTo(x, y + radius);
  c.quadraticCurveTo(x, y, x + radius, y);
  c.closePath();
  c.fill();
}

function drawOmsThreshold(c: CanvasRenderingContext2D, width: number, height: number, isDark: boolean) {
  const omsY = Math.round(height * 0.34);

  c.save();
  c.setLineDash([5, 4]);
  c.strokeStyle = isDark ? "rgba(245,158,11,0.55)" : "rgba(217,119,6,0.52)";
  c.lineWidth = 1;
  c.beginPath();
  c.moveTo(0, omsY);
  c.lineTo(width, omsY);
  c.stroke();
  c.setLineDash([]);

  // Crisp "OMS 45 dB" pill label at right edge
  const label = "OMS 45 dB";
  c.font = "600 10px ui-sans-serif, system-ui, -apple-system, sans-serif";
  const textWidth = c.measureText(label).width;
  const padX = 7;
  const pillW = textWidth + padX * 2;
  const pillH = 18;
  const pillX = width - pillW - 8;
  const pillY = omsY - pillH - 4;

  c.fillStyle = isDark ? "rgba(15,20,27,0.88)" : "rgba(255,255,255,0.94)";
  c.strokeStyle = isDark ? "rgba(245,158,11,0.45)" : "rgba(217,119,6,0.4)";
  c.lineWidth = 1;
  c.beginPath();
  c.roundRect(pillX, pillY, pillW, pillH, 9);
  c.fill();
  c.stroke();

  c.fillStyle = isDark ? "#FBBF24" : "#B45309";
  c.textBaseline = "middle";
  c.fillText(label, pillX + padX, pillY + pillH / 2 + 0.5);
  c.restore();
}

export default function AcousticLab({ result, onComplete }: Props) {
  const { theme } = useTheme();
  const isDarkRef = useRef(theme === "dark");
  isDarkRef.current = theme === "dark";

  const [running, setRunning] = useState(false);
  const [phase, setPhase] = useState<"idle" | "ambient" | "clap">("idle");
  const [liveDb, setLiveDb] = useState(34);
  const [clapDetected, setClapDetected] = useState(false);
  const [micError, setMicError] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const ctxRef = useRef<AudioContext | null>(null);
  const smoothedDbRef = useRef<number>(34);

  const cleanupAudio = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (ctxRef.current) {
      ctxRef.current.close().catch(() => {});
      ctxRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      cleanupAudio();
    };
  }, [cleanupAudio]);

  // Draw resting canvas baseline + OMS 45 dB reference threshold whenever idle or theme switches
  useEffect(() => {
    if (running) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const c = canvas.getContext("2d");
    if (!c) return;
    const isDark = theme === "dark";

    c.fillStyle = isDark ? "#0F141B" : "#F9FAFC";
    c.fillRect(0, 0, canvas.width, canvas.height);

    c.strokeStyle = isDark ? "rgba(255,255,255,0.08)" : "#CBD5E1";
    c.lineWidth = 1;
    c.beginPath();
    c.moveTo(0, canvas.height / 2);
    c.lineTo(canvas.width, canvas.height / 2);
    c.stroke();

    drawOmsThreshold(c, canvas.width, canvas.height, isDark);
  }, [running, theme]);

  const startDiagnostic = async () => {
    cleanupAudio();
    triggerHaptic("tap");
    setMicError(null);
    setRunning(true);
    setPhase("ambient");
    setClapDetected(false);
    smoothedDbRef.current = 34;

    const ambientSamplesDba: number[] = [];
    const clapEnvelope: { tMs: number; db: number }[] = [];
    let peakDb = 24;
    let ambientBaselineLeq = 42;
    let clapTime: number | null = null;
    let inClapPhase = false;
    let clapSuccessHapticFired = false;

    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      ctxRef.current = ctx;

      if (ctx.state === "suspended") {
        await ctx.resume();
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
      });
      streamRef.current = stream;

      if (ctx.state === "suspended") {
        await ctx.resume();
      }

      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 2048;
      // Low smoothing keeps FFT energy decay crisp for RT60 linear regression
      analyser.smoothingTimeConstant = 0.25;
      source.connect(analyser);

      const useFloatTime = typeof analyser.getFloatTimeDomainData === "function";
      const useFloatFreq = typeof analyser.getFloatFrequencyData === "function";
      const floatBuf = new Float32Array(analyser.fftSize);
      const byteBuf = new Uint8Array(analyser.fftSize);
      const floatFreqBuf = new Float32Array(analyser.frequencyBinCount);
      const freqBuf = new Uint8Array(analyser.frequencyBinCount);
      const sampleRate = ctx.sampleRate || 48000;
      const start = performance.now();
      const ambientDurationMs = 2800;
      const totalDuration = 5500;

      const draw = () => {
        if (!streamRef.current || !ctxRef.current) return;

        const now = performance.now();
        const elapsed = now - start;

        if (elapsed > ambientDurationMs && !inClapPhase) {
          inClapPhase = true;
          ambientBaselineLeq = computeAcousticStats(ambientSamplesDba).leqDb;
          setPhase("clap");
        }

        let sumSquares = 0;
        if (useFloatTime) {
          analyser.getFloatTimeDomainData(floatBuf);
          for (let i = 0; i < floatBuf.length; i++) {
            const sample = floatBuf[i];
            sumSquares += sample * sample;
          }
        } else {
          analyser.getByteTimeDomainData(byteBuf);
          for (let i = 0; i < byteBuf.length; i++) {
            const sample = (byteBuf[i] - 128) / 128;
            floatBuf[i] = sample;
            sumSquares += sample * sample;
          }
        }

        analyser.getByteFrequencyData(freqBuf);

        let instantDba: number;
        if (useFloatFreq) {
          analyser.getFloatFrequencyData(floatFreqBuf);
          instantDba = computeAWeightedDba(floatFreqBuf, sampleRate);
        } else {
          const rms = Math.sqrt(sumSquares / floatBuf.length);
          const dbfs = 20 * Math.log10(Math.max(rms, 1e-6));
          instantDba = clamp(Math.round((dbfs + 102) * 10) / 10, 24, 108);
        }

        // Smooth slightly for readability while preserving fast peaks
        smoothedDbRef.current =
          instantDba > smoothedDbRef.current
            ? smoothedDbRef.current * 0.35 + instantDba * 0.65
            : smoothedDbRef.current * 0.72 + instantDba * 0.28;

        const displayDb = clamp(Math.round(smoothedDbRef.current), 24, 108);
        setLiveDb(displayDb);

        if (elapsed <= ambientDurationMs) {
          ambientSamplesDba.push(instantDba);
        } else {
          clapEnvelope.push({ tMs: elapsed, db: instantDba });

          if (!clapTime && instantDba >= ambientBaselineLeq + 12) {
            clapTime = now;
            setClapDetected(true);
            triggerHaptic("tap");
          } else if (clapTime && !clapSuccessHapticFired && instantDba <= ambientBaselineLeq + 5) {
            clapSuccessHapticFired = true;
            triggerHaptic("success");
          }
        }

        const roundedInstant = Math.round(instantDba);
        if (roundedInstant > peakDb) peakDb = roundedInstant;

        const canvas = canvasRef.current;
        if (canvas) {
          const c = canvas.getContext("2d");
          if (c) {
            const isDark = isDarkRef.current;
            const w = canvas.width;
            const h = canvas.height;
            const midY = h / 2;

            c.fillStyle = isDark ? "#0F141B" : "#F9FAFC";
            c.fillRect(0, 0, w, h);

            // Active color theme (emerald / amber / red)
            const waveColor =
              displayDb > 62 ? "#EF4444" : displayDb > 48 ? "#F59E0B" : "#10B981";
            const rgb =
              displayDb > 62
                ? "239,68,68"
                : displayDb > 48
                ? "245,158,11"
                : "16,185,129";

            // Layer 1: Crisp rounded frequency bars behind waveform
            const barCount = 36;
            const barGap = 4;
            const usableW = w - 16;
            const barW = Math.max(3, (usableW - barGap * (barCount - 1)) / barCount);
            const maxBin = Math.min(freqBuf.length - 1, 180);
            c.fillStyle = `rgba(${rgb},${isDark ? 0.2 : 0.16})`;
            for (let b = 0; b < barCount; b++) {
              const binIdx = 2 + Math.floor((b / barCount) * (maxBin - 2));
              const norm = freqBuf[binIdx] / 255;
              const barH = Math.max(4, Math.round(norm * (h * 0.72)));
              const bx = 8 + b * (barW + barGap);
              const by = h - 4 - barH;
              drawRoundedBar(c, bx, by, barW, barH, 3);
            }

            // Center reference line
            c.strokeStyle = isDark ? "rgba(255,255,255,0.08)" : "#CBD5E1";
            c.lineWidth = 1;
            c.beginPath();
            c.moveTo(0, midY);
            c.lineTo(w, midY);
            c.stroke();

            // Layer 2: Dashed OMS 45 dB reference threshold line
            drawOmsThreshold(c, w, h, isDark);

            // Layer 3: Dual-layer waveform with soft vertical gradient fill + crisp stroke
            const step = Math.max(1, Math.floor(floatBuf.length / 280));
            const count = Math.floor(floatBuf.length / step);
            const slice = w / Math.max(1, count - 1);
            const gain = 2.4;

            const points: { x: number; y: number }[] = [];
            for (let j = 0; j < count; j++) {
              const sample = clamp(floatBuf[j * step] * gain, -0.95, 0.95);
              points.push({
                x: j * slice,
                y: midY + sample * (midY - 8),
              });
            }

            if (points.length > 1) {
              const grad = c.createLinearGradient(0, 0, 0, h);
              grad.addColorStop(0, `rgba(${rgb},0.28)`);
              grad.addColorStop(0.55, `rgba(${rgb},0.12)`);
              grad.addColorStop(1, `rgba(${rgb},0.0)`);

              c.fillStyle = grad;
              c.beginPath();
              c.moveTo(points[0].x, h);
              for (let j = 0; j < points.length; j++) {
                c.lineTo(points[j].x, points[j].y);
              }
              c.lineTo(points[points.length - 1].x, h);
              c.closePath();
              c.fill();

              c.strokeStyle = waveColor;
              c.lineWidth = 2.2;
              c.lineJoin = "round";
              c.lineCap = "round";
              c.beginPath();
              c.moveTo(points[0].x, points[0].y);
              for (let j = 1; j < points.length; j++) {
                c.lineTo(points[j].x, points[j].y);
              }
              c.stroke();
            }
          }
        }

        if (elapsed < totalDuration) {
          rafRef.current = requestAnimationFrame(draw);
        } else {
          cleanupAudio();

          const { leqDb, l90Db } = computeAcousticStats(ambientSamplesDba);
          const rt60 = estimateRt60Ms(clapEnvelope, leqDb);

          if ((rt60.clapDetected || clapTime) && !clapSuccessHapticFired) {
            clapSuccessHapticFired = true;
            triggerHaptic("success");
          }

          const isolationGrade: AcousticAnalysis["isolationGrade"] =
            leqDb < 46 && rt60.echoMs < 350 ? "Excellente" : leqDb < 60 ? "Moyenne" : "Faible";
          const acousticScore = clamp(
            Math.round(122 - leqDb * 1.15 - Math.max(0, rt60.echoMs - 240) * 0.03),
            12,
            96
          );

          onComplete({
            ambientDb: leqDb,
            leqDb,
            l90Db,
            weighting: "dBA",
            peakDb: Math.max(peakDb, leqDb),
            echoMs: rt60.echoMs,
            clapDetected: rt60.clapDetected,
            isolationGrade,
            acousticScore,
          });
          setRunning(false);
          setPhase("idle");
        }
      };

      rafRef.current = requestAnimationFrame(draw);
    } catch {
      cleanupAudio();
      setMicError("Accès micro refusé ou indisponible. Autorisez le microphone et réessayez.");
      setRunning(false);
      setPhase("idle");
    }
  };

  const shownDb = running ? liveDb : result?.leqDb ?? result?.ambientDb;
  const meterPercent = clamp(Math.round(((shownDb ?? 24) - 24) / 0.84), 0, 100);
  const activeDb = shownDb ?? 0;
  const meterColor = activeDb > 62 ? "bg-[#EF4444]" : activeDb > 48 ? "bg-amber-400" : "bg-[#10B981]";

  return (
    <div className="flex flex-col items-center gap-5">
      {/* Live dBA Hero */}
      <StepChrome delay={0.03} className="text-center">
        <div className="tabular-nums text-[48px] font-bold leading-none tracking-[-0.03em] text-[#465568] dark:text-white">
          {shownDb ?? "--"}{" "}
          <span className="text-xl font-medium text-[#7B8796] dark:text-white/50">dBA</span>
        </div>
        <div className="mt-2 inline-flex items-center gap-1.5 text-xs text-[#5D6A7B] dark:text-white/60">
          {phase === "ambient" && (
            <>
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#10B981]" />
              <span>Silence — mesure Leq / L90 (dBA)</span>
            </>
          )}
          {phase === "clap" && (
            <span className="inline-flex items-center gap-1.5 font-medium text-[#465568] dark:text-white">
              <Hand className="h-3.5 w-3.5" strokeWidth={1.75} />
              <span>{clapDetected ? "Écho RT60 capté" : "Tapez dans vos mains"}</span>
            </span>
          )}
          {phase === "idle" && <span>Seuil OMS nuit &lt; 45 dBA · Pondération A</span>}
        </div>
      </StepChrome>

      {/* Minimalist Waveform Card + Live Level Bar + Orbiting Acoustic Micro-Badges */}
      <div className="relative w-full">
        <OrbitPopIcon
          delay={0.22}
          originOffset={{ x: 14, y: 12 }}
          initialRotate={-18}
          className="pointer-events-none absolute -left-2 -top-2.5 z-20"
        >
          <span
            className={`flex h-7 w-7 items-center justify-center rounded-full border bg-white shadow-[0_8px_18px_rgba(70,85,104,0.14)] backdrop-blur-xl dark:bg-[#171E28]/95 dark:shadow-[0_8px_20px_rgba(0,0,0,0.55)] ${
              running
                ? "border-[#10B981]/50 text-[#059669] dark:text-[#10B981]"
                : "border-[#CBD5E1] text-[#465568] dark:border-white/[0.16] dark:text-white/80"
            }`}
          >
            <Mic className="h-3.5 w-3.5" strokeWidth={2} />
          </span>
        </OrbitPopIcon>

        <OrbitPopIcon
          delay={0.29}
          originOffset={{ x: -14, y: 12 }}
          initialRotate={18}
          className="pointer-events-none absolute -right-2 -top-2.5 z-20"
        >
          <span
            className={`flex h-7 w-7 items-center justify-center rounded-full border bg-white shadow-[0_8px_18px_rgba(70,85,104,0.14)] backdrop-blur-xl dark:bg-[#171E28]/95 dark:shadow-[0_8px_20px_rgba(0,0,0,0.55)] ${
              result || clapDetected
                ? "border-[#10B981]/50 text-[#059669] dark:text-[#10B981]"
                : "border-[#CBD5E1] text-[#5D6A7B] dark:border-white/[0.16] dark:text-white/75"
            }`}
          >
            {result ? (
              <Check className="h-3.5 w-3.5" strokeWidth={2.4} />
            ) : (
              <Hand className="h-3.5 w-3.5" strokeWidth={2} />
            )}
          </span>
        </OrbitPopIcon>

        <StepChrome delay={0.06} className="w-full">
          <div className="w-full space-y-2.5 overflow-hidden rounded-2xl border border-[#CBD5E1] bg-white p-3 shadow-[0_8px_24px_rgba(70,85,104,0.06)] dark:border-white/[0.10] dark:bg-[#0F141B] dark:shadow-none">
            <canvas
              ref={canvasRef}
              width={560}
              height={110}
              className="h-28 w-full rounded-xl bg-[#F9FAFC] dark:bg-[#0F141B]"
            />
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#E4E7EC] dark:bg-white/[0.08]">
              <div
                className={`h-full rounded-full transition-all duration-75 ${meterColor}`}
                style={{ width: `${running || result ? meterPercent : 0}%` }}
              />
            </div>
          </div>
        </StepChrome>
      </div>

      {micError && (
        <p className="text-center text-xs text-[#5D6A7B] dark:text-white/60">{micError}</p>
      )}

      {/* Clean 4-Metric Result Strip: Leq (OMS), L90 (fond calme), RT60, Isolation */}
      {result && (
        <StepChrome delay={0.04} className="grid w-full grid-cols-4 gap-1.5 pt-1 text-center">
          <div>
            <div className="tabular-nums text-[15px] font-semibold text-[#465568] dark:text-white">
              {result.leqDb ?? result.ambientDb} dBA
            </div>
            <div className="mt-0.5 text-[10px] text-[#5D6A7B] dark:text-white/45">
              Leq (OMS)
            </div>
          </div>
          <div>
            <div className="tabular-nums text-[15px] font-semibold text-[#465568] dark:text-white">
              {result.l90Db ?? Math.max(24, result.ambientDb - 4)} dBA
            </div>
            <div className="mt-0.5 text-[10px] text-[#5D6A7B] dark:text-white/45">
              L90 (fond)
            </div>
          </div>
          <div>
            <div className="tabular-nums text-[15px] font-semibold text-[#465568] dark:text-white">
              {result.echoMs} ms
            </div>
            <div className="mt-0.5 text-[10px] text-[#5D6A7B] dark:text-white/45">
              {result.clapDetected === false ? "RT60 est." : "RT60"}
            </div>
          </div>
          <div>
            <div className="truncate text-[15px] font-semibold text-[#465568] dark:text-white">
              {result.isolationGrade}
            </div>
            <div className="mt-0.5 text-[10px] text-[#5D6A7B] dark:text-white/45">Isolation</div>
          </div>
        </StepChrome>
      )}

      {/* Primary Action Button: holds Anchor A & Anchor B while awaiting measurement; yields to Step 3 Continuer once complete */}
      {!result ? (
        <ScanHeroPill
          as="button"
          variant="solid"
          impulseKey="step-3-acoustic-start"
          onClick={startDiagnostic}
          disabled={running}
          className="flex h-[52px] w-full pl-5 pr-2.5 text-[15px] font-semibold"
          innerClassName="justify-between gap-2"
        >
          <span className="w-8 shrink-0" aria-hidden="true" />
          <span>{running ? "Mesure en cours..." : "Lancer le test"}</span>
          <ScanSensorOrb size="sm" tone="obsidian" pulse={running}>
            {running ? (
              <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.9} />
            ) : (
              <Volume2 className="h-4 w-4" strokeWidth={1.9} />
            )}
          </ScanSensorOrb>
        </ScanHeroPill>
      ) : (
        <StepChrome delay={0.06} className="w-full">
          <button
            type="button"
            onClick={startDiagnostic}
            disabled={running}
            className="flex h-12 w-full items-center justify-center gap-2 rounded-full border border-[#CBD5E1] bg-white px-5 text-xs font-semibold text-[#465568] transition hover:bg-[#ECEFF3] active:scale-[0.99] disabled:opacity-50 dark:border-white/[0.14] dark:bg-white/[0.08] dark:text-white dark:backdrop-blur-xl dark:hover:bg-white/[0.14]"
          >
            {running ? (
              <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} />
            ) : (
              <Volume2 className="h-4 w-4" strokeWidth={1.75} />
            )}
            <span>{running ? "Mesure en cours..." : "Refaire le test"}</span>
          </button>
        </StepChrome>
      )}
    </div>
  );
}
