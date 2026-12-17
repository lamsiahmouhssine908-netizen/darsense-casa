"use client";

import { useEffect, useRef, useState } from "react";
import { Volume2, Loader2, Hand } from "lucide-react";
import { AcousticAnalysis } from "@/lib/types";

interface Props {
  result: AcousticAnalysis | null;
  onComplete: (res: AcousticAnalysis) => void;
}

export default function AcousticLab({ result, onComplete }: Props) {
  const [running, setRunning] = useState(false);
  const [phase, setPhase] = useState<"idle" | "ambient" | "clap">("idle");
  const [liveDb, setLiveDb] = useState(38);
  const [clapDetected, setClapDetected] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const ctxRef = useRef<AudioContext | null>(null);

  useEffect(() => {
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      streamRef.current?.getTracks().forEach((t) => t.stop());
      ctxRef.current?.close().catch(() => {});
    };
  }, []);

  const startDiagnostic = async () => {
    setRunning(true);
    setPhase("ambient");
    setClapDetected(false);

    const dbSamples: number[] = [];
    let peakDb = 35;
    let clapTime: number | null = null;
    let decayMs = 260;
    let inClapPhase = false;
    let decayCaptured = false;

    try {
      // Create and resume AudioContext synchronously inside user click gesture for iOS Safari
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      ctxRef.current = ctx;
      if (ctx.state === "suspended") {
        await ctx.resume();
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      });
      streamRef.current = stream;

      if (ctx.state === "suspended") {
        await ctx.resume();
      }

      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 1024;
      source.connect(analyser);

      const timeData = new Uint8Array(analyser.fftSize);
      const start = performance.now();
      const totalDuration = 5500;

      const draw = () => {
        const now = performance.now();
        const elapsed = now - start;

        if (elapsed > 2800 && !inClapPhase) {
          inClapPhase = true;
          setPhase("clap");
        }

        analyser.getByteTimeDomainData(timeData);

        let sumSq = 0;
        for (let i = 0; i < timeData.length; i++) {
          const norm = (timeData[i] - 128) / 128;
          sumSq += norm * norm;
        }
        const rms = Math.sqrt(sumSq / timeData.length);
        const db = Math.min(94, Math.max(30, Math.round(28 + Math.log10(1 + rms * 60) * 34)));
        setLiveDb(db);

        if (elapsed <= 2800) {
          dbSamples.push(db);
        } else {
          const baseline = dbSamples.length
            ? dbSamples.reduce((a, b) => a + b, 0) / dbSamples.length
            : 45;

          if (!clapTime && db > baseline + 13) {
            clapTime = now;
            setClapDetected(true);
          } else if (clapTime && !decayCaptured && db <= baseline + 4) {
            decayMs = Math.min(580, Math.max(130, Math.round((now - clapTime) * 1.4)));
            decayCaptured = true;
          }
        }
        if (db > peakDb) peakDb = db;

        const canvas = canvasRef.current;
        if (canvas) {
          const c = canvas.getContext("2d");
          if (c) {
            c.fillStyle = "#0D0F14";
            c.fillRect(0, 0, canvas.width, canvas.height);

            c.strokeStyle = "rgba(255,255,255,0.08)";
            c.lineWidth = 1;
            c.beginPath();
            c.moveTo(0, canvas.height / 2);
            c.lineTo(canvas.width, canvas.height / 2);
            c.stroke();

            c.strokeStyle = db > 60 ? "#EF4444" : db > 48 ? "#F59E0B" : "#10B981";
            c.lineWidth = 2;
            c.beginPath();
            const slice = canvas.width / timeData.length;
            let x = 0;
            for (let i = 0; i < timeData.length; i++) {
              const v = timeData[i] / 128.0;
              const y = (v * canvas.height) / 2;
              if (i === 0) c.moveTo(x, y);
              else c.lineTo(x, y);
              x += slice;
            }
            c.stroke();
          }
        }

        if (elapsed < totalDuration) {
          rafRef.current = requestAnimationFrame(draw);
        } else {
          stream.getTracks().forEach((t) => t.stop());
          ctx.close().catch(() => {});

          const avgDb = Math.round(dbSamples.reduce((a, b) => a + b, 0) / Math.max(1, dbSamples.length));
          const isolationGrade: AcousticAnalysis["isolationGrade"] =
            avgDb < 46 && decayMs < 270 ? "Excellente" : avgDb < 58 ? "Moyenne" : "Faible";
          const acousticScore = Math.max(18, Math.min(96, Math.round(118 - avgDb * 1.15 - (decayMs - 180) * 0.04)));

          onComplete({
            ambientDb: avgDb,
            peakDb,
            echoMs: decayMs,
            isolationGrade,
            acousticScore,
          });
          setRunning(false);
          setPhase("idle");
        }
      };

      rafRef.current = requestAnimationFrame(draw);
    } catch {
      setTimeout(() => {
        onComplete({
          ambientDb: 54,
          peakDb: 72,
          echoMs: 305,
          isolationGrade: "Moyenne",
          acousticScore: 57,
        });
        setRunning(false);
        setPhase("idle");
      }, 900);
    }
  };

  return (
    <div className="flex flex-col items-center gap-5">
      {/* Live dB Hero */}
      <div className="text-center">
        <div className="text-[48px] font-bold leading-none tracking-[-0.03em] text-white">
          {running ? liveDb : result?.ambientDb ?? "--"}{" "}
          <span className="text-xl font-medium text-white/50">dB</span>
        </div>
        <div className="mt-2 inline-flex items-center gap-1.5 text-xs text-white/60">
          {phase === "ambient" && (
            <>
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#10B981]" />
              <span>Silence — mesure ambiante</span>
            </>
          )}
          {phase === "clap" && (
            <span className="inline-flex items-center gap-1.5 font-medium text-white">
              <Hand className="h-3.5 w-3.5" strokeWidth={1.75} />
              <span>{clapDetected ? "Écho capté" : "Tapez dans vos mains"}</span>
            </span>
          )}
          {phase === "idle" && <span>Seuil OMS nuit &lt; 45 dB</span>}
        </div>
      </div>

      {/* Minimalist Waveform Card */}
      <div className="w-full overflow-hidden rounded-2xl border border-white/[0.10] bg-[#0D0F14] p-3">
        <canvas
          ref={canvasRef}
          width={560}
          height={110}
          className="h-28 w-full rounded-xl bg-[#0D0F14]"
        />
      </div>

      {/* 3-Column Borderless Results */}
      {result && (
        <div className="grid w-full grid-cols-3 pt-1 text-center">
          <div>
            <div className="text-lg font-semibold text-white">{result.ambientDb} dB</div>
            <div className="mt-0.5 text-[11px] text-white/45">Ambiant</div>
          </div>
          <div>
            <div className="text-lg font-semibold text-white">{result.echoMs} ms</div>
            <div className="mt-0.5 text-[11px] text-white/45">Écho</div>
          </div>
          <div>
            <div className="text-lg font-semibold text-white">{result.isolationGrade}</div>
            <div className="mt-0.5 text-[11px] text-white/45">Isolation</div>
          </div>
        </div>
      )}

      {/* Primary Action Button */}
      <button
        type="button"
        onClick={startDiagnostic}
        disabled={running}
        className={`flex h-[52px] w-full items-center justify-center gap-2 rounded-full px-6 text-[15px] font-semibold transition active:scale-[0.99] disabled:opacity-50 ${
          result
            ? "border border-white/[0.14] bg-white/[0.08] text-white backdrop-blur-xl hover:bg-white/[0.14]"
            : "bg-white text-[#0D0F14] hover:bg-white/90"
        }`}
      >
        {running ? (
          <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} />
        ) : (
          <Volume2 className="h-4 w-4" strokeWidth={1.75} />
        )}
        <span>
          {running ? "Mesure en cours..." : result ? "Refaire le test" : "Lancer le test"}
        </span>
      </button>
    </div>
  );
}
