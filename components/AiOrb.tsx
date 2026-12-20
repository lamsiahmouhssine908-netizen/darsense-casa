"use client";

import { motion, useReducedMotion } from "framer-motion";

interface AiOrbProps {
  size?: "sm" | "md" | "lg";
  active?: boolean;
  tone?: "emerald" | "amber" | "slate";
  className?: string;
}

const SIZE_MAP: Record<
  NonNullable<AiOrbProps["size"]>,
  { box: number; core: number; ringOuter: number; ringInner: number }
> = {
  sm: { box: 32, core: 16, ringOuter: 30, ringInner: 23 },
  md: { box: 56, core: 28, ringOuter: 52, ringInner: 40 },
  lg: { box: 84, core: 42, ringOuter: 78, ringInner: 60 },
};

const CORE_GRADIENT: Record<NonNullable<AiOrbProps["tone"]>, string> = {
  emerald:
    "radial-gradient(circle at 32% 28%, #FFFFFF 0%, #A7F3D0 24%, #10B981 56%, #465568 100%)",
  amber:
    "radial-gradient(circle at 32% 28%, #FFFFFF 0%, #FDE68A 24%, #F59E0B 56%, #465568 100%)",
  slate:
    "radial-gradient(circle at 32% 28%, #FFFFFF 0%, #CBD5E1 26%, #64748B 58%, #374454 100%)",
};

const HALO_BG: Record<NonNullable<AiOrbProps["tone"]>, string> = {
  emerald: "bg-[#10B981]/35 dark:bg-[#10B981]/30",
  amber: "bg-[#F59E0B]/40 dark:bg-[#F59E0B]/32",
  slate: "bg-[#465568]/30 dark:bg-slate-400/25",
};

const RING_STROKE: Record<NonNullable<AiOrbProps["tone"]>, string> = {
  emerald: "border-[#10B981]/45 dark:border-[#34D399]/50",
  amber: "border-[#F59E0B]/50 dark:border-[#FBBF24]/55",
  slate: "border-[#465568]/40 dark:border-slate-300/35",
};

const NODE_DOT: Record<NonNullable<AiOrbProps["tone"]>, string> = {
  emerald: "bg-[#10B981] shadow-[0_0_8px_rgba(16,185,129,0.85)]",
  amber: "bg-[#F59E0B] shadow-[0_0_8px_rgba(245,158,11,0.85)]",
  slate: "bg-[#465568] dark:bg-white shadow-[0_0_8px_rgba(148,163,184,0.8)]",
};

export default function AiOrb({
  size = "md",
  active = false,
  tone = "emerald",
  className = "",
}: AiOrbProps) {
  const reducedMotion = Boolean(useReducedMotion());
  const dim = SIZE_MAP[size];

  const outerDuration = active ? 3.2 : 8.5;
  const innerDuration = active ? 4.4 : 11.5;
  const breatheDuration = active ? 1.5 : 3.2;

  return (
    <div
      aria-hidden="true"
      style={{ width: dim.box, height: dim.box }}
      className={`relative inline-flex shrink-0 items-center justify-center ${className}`}
    >
      {/* Ambient Radial Glow Halo */}
      <motion.span
        animate={
          reducedMotion
            ? { scale: 1, opacity: active ? 0.65 : 0.4 }
            : {
                scale: active ? [0.92, 1.24, 0.92] : [0.95, 1.1, 0.95],
                opacity: active ? [0.48, 0.85, 0.48] : [0.3, 0.55, 0.3],
              }
        }
        transition={
          reducedMotion
            ? { duration: 0 }
            : { duration: breatheDuration, repeat: Infinity, ease: "easeInOut" }
        }
        className={`pointer-events-none absolute inset-0 rounded-full blur-md will-change-transform ${HALO_BG[tone]}`}
      />

      {/* Concentric Orbital Ring #1 (Outer clockwise) */}
      <motion.span
        style={{ width: dim.ringOuter, height: dim.ringOuter }}
        animate={
          reducedMotion
            ? { rotate: 0 }
            : {
                rotate: 360,
                scale: active ? [1, 1.06, 1] : 1,
              }
        }
        transition={
          reducedMotion
            ? { duration: 0 }
            : {
                rotate: { duration: outerDuration, repeat: Infinity, ease: "linear" },
                scale: { duration: breatheDuration, repeat: Infinity, ease: "easeInOut" },
              }
        }
        className={`pointer-events-none absolute rounded-full border border-dashed will-change-transform ${RING_STROKE[tone]}`}
      >
        <span
          className={`absolute -top-[2px] left-1/2 h-1.5 w-1.5 -translate-x-1/2 rounded-full ${NODE_DOT[tone]}`}
        />
      </motion.span>

      {/* Concentric Orbital Ring #2 (Inner counter-clockwise) */}
      <motion.span
        style={{ width: dim.ringInner, height: dim.ringInner }}
        animate={
          reducedMotion
            ? { rotate: 0 }
            : {
                rotate: -360,
                opacity: active ? [0.55, 0.95, 0.55] : [0.35, 0.65, 0.35],
              }
        }
        transition={
          reducedMotion
            ? { duration: 0 }
            : {
                rotate: { duration: innerDuration, repeat: Infinity, ease: "linear" },
                opacity: { duration: breatheDuration, repeat: Infinity, ease: "easeInOut" },
              }
        }
        className={`pointer-events-none absolute rounded-full border will-change-transform ${RING_STROKE[tone]}`}
      />

      {/* Luminous Gradient Core Sphere */}
      <motion.span
        style={{
          width: dim.core,
          height: dim.core,
          background: CORE_GRADIENT[tone],
        }}
        animate={
          reducedMotion
            ? { scale: 1 }
            : {
                scale: active ? [0.94, 1.12, 0.94] : [0.97, 1.04, 0.97],
              }
        }
        transition={
          reducedMotion
            ? { duration: 0 }
            : { duration: breatheDuration, repeat: Infinity, ease: "easeInOut" }
        }
        className="relative z-10 rounded-full shadow-[0_0_16px_rgba(16,185,129,0.42)] ring-1 ring-white/40 will-change-transform"
      />
    </div>
  );
}
