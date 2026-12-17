"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  LayoutGroup,
  motion,
  useAnimationControls,
  useReducedMotion,
} from "framer-motion";
import {
  Activity,
  AudioLines,
  Camera,
  Check,
  Compass,
  MapPin,
  Mic,
  Navigation,
  ScanEye,
  Sparkles,
  Sun,
  Wifi,
} from "lucide-react";
import { useTheme } from "@/components/ThemeProvider";
import HomeInspectorLogo from "@/components/HomeInspectorLogo";

export type ScanStepNum = 1 | 2 | 3 | 4 | 5;

export type CameraPhase =
  | "idle"
  | "dolly-in"
  | "zoom-through"
  | "dolly-out"
  | "cascade-exit";

export type StepTransitionKind = "dolly" | "zoom-through";

export const CAMERA_SPRING = {
  type: "spring" as const,
  stiffness: 320,
  damping: 27,
  mass: 0.85,
};

export const ORBIT_POP_SPRING = {
  type: "spring" as const,
  stiffness: 480,
  damping: 19,
  mass: 0.75,
};

export const PROGRESS_SPRING = {
  type: "spring" as const,
  stiffness: 380,
  damping: 28,
  mass: 0.75,
};

export const WHIP_EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];
export const SNAP_OUT_EASE: [number, number, number, number] = [0.4, 0, 1, 1];
export const GRAVITY_EASE: [number, number, number, number] = [0.55, 0.05, 0.9, 0.3];

export const SCAN_STEP_LABELS: Record<ScanStepNum, string> = {
  1: "Position GPS",
  2: "Boussole Soleil",
  3: "Acoustique",
  4: "Murs 360°",
  5: "Réseau",
};

interface FocalVector {
  x: number;
  y: number;
}

const STEP_FOCAL_VECTORS: Record<ScanStepNum, FocalVector> = {
  1: { x: 0, y: -24 },
  2: { x: -8, y: 12 },
  3: { x: 6, y: -20 },
  4: { x: -6, y: 16 },
  5: { x: 0, y: -18 },
};

interface ScanMotionContextValue {
  step: ScanStepNum;
  phase: CameraPhase;
  direction: 1 | -1;
  transitionSeq: number;
  isExitingStep: boolean;
  reducedMotion: boolean;
  focalOffset: FocalVector;
}

const ScanMotionContext = createContext<ScanMotionContextValue>({
  step: 1,
  phase: "idle",
  direction: 1,
  transitionSeq: 0,
  isExitingStep: false,
  reducedMotion: false,
  focalOffset: { x: 0, y: 0 },
});

export function useScanMotion() {
  return useContext(ScanMotionContext);
}

/**
 * Choreographs 2-phase virtual camera transitions across /scan steps:
 * Phase 1 (135-150ms): Satellite icons snap out + hero pill flashes/tilts + camera pushes in / zooms through.
 * Phase 2 (~340ms): Atomic step swap triggers Framer Motion layoutId hero morphing + Dolly-Out camera reveal.
 */
export function useScanCameraController(initialStep: ScanStepNum = 1) {
  const reducedMotion = Boolean(useReducedMotion());
  const [step, setStep] = useState<ScanStepNum>(initialStep);
  const [phase, setPhase] = useState<CameraPhase>("idle");
  const [direction, setDirection] = useState<1 | -1>(1);
  const [transitionSeq, setTransitionSeq] = useState(0);

  const stepRef = useRef<ScanStepNum>(initialStep);
  const pushTimerRef = useRef<number | null>(null);
  const settleTimerRef = useRef<number | null>(null);

  useEffect(() => {
    stepRef.current = step;
  }, [step]);

  const clearTimers = useCallback(() => {
    if (pushTimerRef.current !== null) {
      window.clearTimeout(pushTimerRef.current);
      pushTimerRef.current = null;
    }
    if (settleTimerRef.current !== null) {
      window.clearTimeout(settleTimerRef.current);
      settleTimerRef.current = null;
    }
  }, []);

  useEffect(() => clearTimers, [clearTimers]);

  const goToStep = useCallback(
    (target: ScanStepNum, kind?: StepTransitionKind) => {
      const current = stepRef.current;
      if (target === current) return;

      clearTimers();
      const dir: 1 | -1 = target > current ? 1 : -1;
      setDirection(dir);

      if (reducedMotion) {
        stepRef.current = target;
        setStep(target);
        setPhase("idle");
        setTransitionSeq((s) => s + 1);
        return;
      }

      const resolvedKind: StepTransitionKind =
        kind ??
        ((current === 1 && target === 2) ||
        (current === 3 && target === 4) ||
        (current === 4 && target === 5)
          ? "zoom-through"
          : "dolly");

      setPhase(resolvedKind === "zoom-through" ? "zoom-through" : "dolly-in");

      const pushDurationMs = resolvedKind === "zoom-through" ? 150 : 135;
      pushTimerRef.current = window.setTimeout(() => {
        pushTimerRef.current = null;
        stepRef.current = target;
        setStep(target);
        setPhase("dolly-out");
        setTransitionSeq((s) => s + 1);

        settleTimerRef.current = window.setTimeout(() => {
          settleTimerRef.current = null;
          setPhase("idle");
        }, 380);
      }, pushDurationMs);
    },
    [clearTimers, reducedMotion]
  );

  const beginCascadeExit = useCallback(() => {
    clearTimers();
    setPhase("cascade-exit");
  }, [clearTimers]);

  const cancelCascadeExit = useCallback(() => {
    clearTimers();
    setPhase("idle");
  }, [clearTimers]);

  return {
    step,
    phase,
    direction,
    transitionSeq,
    reducedMotion,
    goToStep,
    beginCascadeExit,
    cancelCascadeExit,
  };
}

interface ScanMotionProviderProps {
  step: ScanStepNum;
  phase: CameraPhase;
  direction: 1 | -1;
  transitionSeq: number;
  children: React.ReactNode;
}

export function ScanMotionProvider({
  step,
  phase,
  direction,
  transitionSeq,
  children,
}: ScanMotionProviderProps) {
  const reducedMotion = Boolean(useReducedMotion());

  const value = useMemo<ScanMotionContextValue>(
    () => ({
      step,
      phase,
      direction,
      transitionSeq,
      isExitingStep:
        phase === "dolly-in" || phase === "zoom-through" || phase === "cascade-exit",
      reducedMotion,
      focalOffset: STEP_FOCAL_VECTORS[step],
    }),
    [step, phase, direction, transitionSeq, reducedMotion]
  );

  return (
    <ScanMotionContext.Provider value={value}>
      <LayoutGroup id="homepulse-scan-rig">{children}</LayoutGroup>
    </ScanMotionContext.Provider>
  );
}

/**
 * 1. Virtual Camera Rig (`ScanCameraStage` — Dolly, Zoom-Through, Tracking & Subtle Roll)
 */
export function ScanCameraStage({
  children,
  className = "",
}: {
  children: React.ReactNode;
  className?: string;
}) {
  const { phase, direction, transitionSeq, reducedMotion, focalOffset } = useScanMotion();
  const controls = useAnimationControls();
  const mountedRef = useRef(false);
  const directionRef = useRef<1 | -1>(direction);
  const prevPhaseRef = useRef<CameraPhase>(phase);

  directionRef.current = direction;

  useEffect(() => {
    const prevPhase = prevPhaseRef.current;
    prevPhaseRef.current = phase;

    if (reducedMotion) {
      controls.start(
        {
          scale: 1,
          x: 0,
          y: 0,
          rotate: 0,
          filter: "none",
          opacity: phase === "cascade-exit" ? 0 : 1,
        },
        { duration: 0.16, ease: WHIP_EASE }
      );
      return;
    }

    if (phase === "dolly-in") {
      controls.start(
        {
          scale: 1.12,
          x: focalOffset.x,
          y: focalOffset.y,
          rotate: directionRef.current > 0 ? -2 : 2,
          filter: "blur(0px)",
          opacity: 1,
        },
        { duration: 0.135, ease: WHIP_EASE }
      );
    } else if (phase === "zoom-through") {
      controls.start(
        {
          scale: 1.38,
          x: focalOffset.x * 1.25,
          y: focalOffset.y * 1.15,
          rotate: directionRef.current > 0 ? -2.4 : 2.4,
          filter: "blur(8px)",
          opacity: 0,
        },
        { duration: 0.15, ease: WHIP_EASE }
      );
    } else if (phase === "cascade-exit") {
      controls.start(
        {
          scale: 0.94,
          y: 14,
          rotate: 0,
          filter: "blur(6px)",
          opacity: 0,
        },
        { duration: 0.24, ease: SNAP_OUT_EASE }
      );
    } else if (phase === "idle" && prevPhase === "cascade-exit") {
      controls.start(
        {
          scale: 1,
          x: 0,
          y: 0,
          rotate: 0,
          filter: "none",
          opacity: 1,
        },
        CAMERA_SPRING
      );
    }
  }, [phase, focalOffset.x, focalOffset.y, reducedMotion, controls]);

  useLayoutEffect(() => {
    if (!mountedRef.current) {
      mountedRef.current = true;
      controls.set({
        scale: 1,
        x: 0,
        y: 0,
        rotate: 0,
        filter: "none",
        opacity: 1,
      });
      return;
    }

    if (reducedMotion) {
      controls.set({ scale: 1, x: 0, y: 0, rotate: 0, filter: "none", opacity: 0.92 });
      controls.start({ opacity: 1 }, { duration: 0.18, ease: WHIP_EASE });
      return;
    }

    let cancelled = false;
    const dir = directionRef.current;

    controls.set({
      scale: 1.18,
      x: dir > 0 ? 10 : -10,
      y: dir > 0 ? 14 : -10,
      rotate: dir > 0 ? 2.5 : -2.5,
      filter: "blur(6px)",
      opacity: 0.78,
    });

    controls
      .start(
        {
          scale: 1,
          x: 0,
          y: 0,
          rotate: 0,
          filter: "blur(0px)",
          opacity: 1,
        },
        CAMERA_SPRING
      )
      .then(() => {
        if (!cancelled) {
          controls.set({ filter: "none" });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [transitionSeq, reducedMotion, controls]);

  return (
    <div
      className={`relative w-full overflow-x-hidden ${className}`}
      style={{ perspective: "1200px" }}
    >
      <motion.div
        animate={controls}
        className="w-full transform-gpu will-change-transform"
        style={{ transformStyle: "preserve-3d", transformOrigin: "50% 48%" }}
      >
        {children}
      </motion.div>
    </div>
  );
}

/**
 * Secondary step chrome wrapper: recedes & blurs smoothly while the shared-element hero pill morphs.
 */
export function StepChrome({
  children,
  className = "",
  delay = 0.05,
}: {
  children: React.ReactNode;
  className?: string;
  delay?: number;
}) {
  const { isExitingStep, reducedMotion } = useScanMotion();

  if (reducedMotion) {
    return <div className={className}>{children}</div>;
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 14, scale: 0.96 }}
      animate={
        isExitingStep
          ? {
              opacity: 0.18,
              y: -8,
              scale: 0.94,
              filter: "blur(4px)",
              transition: { duration: 0.14, ease: SNAP_OUT_EASE },
            }
          : {
              opacity: 1,
              y: 0,
              scale: 1,
              filter: "blur(0px)",
              transition: { ...CAMERA_SPRING, delay },
            }
      }
      className={`transform-gpu ${className}`}
    >
      {children}
    </motion.div>
  );
}

/**
 * 2A. Anchor A (`layoutId="scan-hero-pill"`):
 * Physically morphs between Step N's primary CTA / control shell and Step N+1's active bar.
 */
interface ScanHeroPillProps {
  as?: "button" | "div";
  variant?: "solid" | "glass";
  forceDarkHud?: boolean;
  impulseKey: string | number;
  className?: string;
  innerClassName?: string;
  onClick?: () => void;
  disabled?: boolean;
  type?: "button" | "submit" | "reset";
  "aria-label"?: string;
  children: React.ReactNode;
}

export function ScanHeroPill({
  as = "button",
  variant = "solid",
  forceDarkHud = false,
  impulseKey,
  className = "",
  innerClassName = "justify-center gap-2",
  onClick,
  disabled,
  type = "button",
  "aria-label": ariaLabel,
  children,
}: ScanHeroPillProps) {
  const { direction, transitionSeq, isExitingStep, reducedMotion } = useScanMotion();
  const shouldArriveImpulse = !reducedMotion && transitionSeq > 0;
  const shouldExitImpulse = !reducedMotion && isExitingStep;

  const baseTone = forceDarkHud
    ? "border border-white/20 bg-[#0F141B]/65 text-white backdrop-blur-xl shadow-[0_10px_28px_rgba(0,0,0,0.45)]"
    : variant === "solid"
    ? "bg-[#465568] text-white shadow-[0_14px_34px_rgba(70,85,104,0.28)] hover:bg-[#374454] dark:bg-white dark:text-[#0F141B] dark:shadow-[0_14px_40px_rgba(0,0,0,0.45)] dark:hover:bg-white/95"
    : "border border-[#CBD5E1] bg-white/90 text-[#465568] shadow-[0_8px_24px_rgba(70,85,104,0.08)] backdrop-blur-xl dark:border-white/[0.16] dark:bg-white/[0.08] dark:text-white dark:shadow-[0_12px_34px_rgba(0,0,0,0.45)]";

  const flashOverlay = !reducedMotion ? (
    <motion.span
      key={`flash-${impulseKey}-${transitionSeq}`}
      aria-hidden="true"
      initial={shouldArriveImpulse ? { x: "-125%", opacity: 0.95 } : { x: "135%", opacity: 0 }}
      animate={
        shouldExitImpulse
          ? {
              x: ["-110%", "125%"],
              opacity: [0, 0.95, 0],
              transition: { duration: 0.16, ease: WHIP_EASE },
            }
          : shouldArriveImpulse
          ? {
              x: ["-125%", "135%"],
              opacity: [0.95, 1, 0],
              transition: { duration: 0.42, ease: WHIP_EASE },
            }
          : { x: "135%", opacity: 0 }
      }
      className="pointer-events-none absolute inset-0 z-10"
      style={{
        background:
          variant === "solid"
            ? "linear-gradient(105deg, transparent 15%, rgba(16,185,129,0.5) 45%, rgba(255,255,255,0.9) 56%, transparent 82%)"
            : "linear-gradient(105deg, transparent 15%, rgba(16,185,129,0.42) 46%, rgba(255,255,255,0.8) 55%, transparent 82%)",
      }}
    />
  ) : null;

  const rotateAnimation = shouldExitImpulse
    ? { rotate: direction > 0 ? 7 : -7, scale: 1.03 }
    : shouldArriveImpulse
    ? {
        rotate: [direction > 0 ? 8 : -8, direction > 0 ? -3 : 3, 0],
        scale: 1,
      }
    : { rotate: 0, scale: 1 };

  const motionTransition = {
    layout: reducedMotion ? { duration: 0.16 } : CAMERA_SPRING,
    rotate: shouldExitImpulse
      ? { duration: 0.14, ease: WHIP_EASE }
      : { duration: 0.42, times: [0, 0.56, 1], ease: WHIP_EASE },
    scale: { duration: 0.18, ease: WHIP_EASE },
  };

  if (as === "div") {
    return (
      <motion.div
        layoutId="scan-hero-pill"
        layout
        animate={rotateAnimation}
        transition={motionTransition}
        style={{ borderRadius: 9999 }}
        className={`relative overflow-hidden transform-gpu will-change-transform ${baseTone} ${className}`}
      >
        {flashOverlay}
        <div className={`relative z-20 flex w-full items-center ${innerClassName}`}>
          {children}
        </div>
      </motion.div>
    );
  }

  return (
    <motion.button
      type={type}
      onClick={onClick}
      disabled={disabled}
      aria-label={ariaLabel}
      layoutId="scan-hero-pill"
      layout
      animate={rotateAnimation}
      whileTap={reducedMotion || disabled ? undefined : { scale: 0.97 }}
      transition={motionTransition}
      style={{ borderRadius: 9999 }}
      className={`relative overflow-hidden transform-gpu will-change-transform disabled:opacity-50 ${baseTone} ${className}`}
    >
      {flashOverlay}
      <div className={`relative z-20 flex w-full items-center ${innerClassName}`}>
        {children}
      </div>
    </motion.button>
  );
}

/**
 * 2B. Anchor B (`layoutId="scan-sensor-orb"`):
 * Circular status/sensor icon orb that detaches from inside the hero pill, lifts, and docks on Step N+1.
 */
export function ScanSensorOrb({
  size = "lg",
  tone = "glass",
  forceDarkHud = false,
  pulse = false,
  className = "",
  children,
}: {
  size?: "sm" | "md" | "lg" | "xl";
  tone?: "obsidian" | "glass" | "emerald";
  forceDarkHud?: boolean;
  pulse?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  const { step, transitionSeq, isExitingStep, reducedMotion } = useScanMotion();
  const shouldLift = !reducedMotion && transitionSeq > 0;

  const sizeClass =
    size === "sm"
      ? "h-8 w-8"
      : size === "md"
      ? "h-11 w-11"
      : size === "xl"
      ? "h-20 w-20"
      : "h-16 w-16";

  const toneClass = forceDarkHud
    ? "bg-[#0F141B]/80 text-[#10B981] border border-white/20 shadow-[0_6px_18px_rgba(0,0,0,0.45)]"
    : tone === "obsidian"
    ? "bg-white text-[#465568] border border-white/40 shadow-[0_4px_14px_rgba(0,0,0,0.2)] dark:bg-[#0F141B] dark:text-[#10B981] dark:border-[#10B981]/35 dark:shadow-[0_6px_18px_rgba(0,0,0,0.45)]"
    : tone === "emerald"
    ? "bg-[#10B981]/14 text-[#059669] border border-[#10B981]/40 shadow-[0_0_24px_rgba(16,185,129,0.2)] backdrop-blur-xl dark:bg-[#10B981]/18 dark:text-[#10B981] dark:border-[#10B981]/45 dark:shadow-[0_0_28px_rgba(16,185,129,0.28)]"
    : "border border-[#CBD5E1] bg-white text-[#465568] shadow-[0_10px_28px_rgba(70,85,104,0.12)] backdrop-blur-xl dark:border-white/[0.16] dark:bg-white/[0.08] dark:text-white dark:shadow-[0_10px_30px_rgba(0,0,0,0.45)]";

  return (
    <motion.div
      layoutId="scan-sensor-orb"
      layout
      animate={
        reducedMotion
          ? undefined
          : isExitingStep
          ? { scale: 1.12, y: -4 }
          : { scale: 1, y: 0 }
      }
      transition={{
        layout: reducedMotion ? { duration: 0.16 } : CAMERA_SPRING,
        scale: { duration: 0.16, ease: WHIP_EASE },
        y: { duration: 0.16, ease: WHIP_EASE },
      }}
      style={{ borderRadius: 9999 }}
      className={`relative flex shrink-0 items-center justify-center transform-gpu will-change-transform ${sizeClass} ${toneClass} ${className}`}
    >
      {shouldLift && !isExitingStep && (
        <motion.span
          key={`orb-echo-${step}-${transitionSeq}`}
          aria-hidden="true"
          initial={{ scale: 0.85, opacity: 0.65 }}
          animate={{ scale: 1.6, opacity: 0 }}
          transition={{ duration: 0.44, ease: WHIP_EASE }}
          className="pointer-events-none absolute inset-0 rounded-full border border-[#10B981]/60"
        />
      )}

      {pulse && !reducedMotion && (
        <motion.span
          aria-hidden="true"
          animate={{ scale: [1, 1.38], opacity: [0.45, 0] }}
          transition={{ duration: 1.4, repeat: Infinity, ease: "easeOut" }}
          className="pointer-events-none absolute inset-0 rounded-full border border-[#10B981]/50"
        />
      )}

      <motion.span
        key={`orb-icon-${step}-${transitionSeq}`}
        initial={shouldLift ? { scale: 0.72, filter: "blur(4px)", opacity: 0.65 } : false}
        animate={{ scale: 1, filter: "blur(0px)", opacity: 1 }}
        transition={{ duration: 0.34, ease: WHIP_EASE }}
        className="relative z-10 flex items-center justify-center"
      >
        {children}
      </motion.span>
    </motion.div>
  );
}

/**
 * 2C. Anchor C (`layoutId="scan-progress-badge"`):
 * Continuously gliding step counter / score capsule inside the 5-step progress track.
 */
export function ScanProgressBadge({
  step,
  metricChip,
}: {
  step: ScanStepNum;
  metricChip?: string | null;
}) {
  const { reducedMotion } = useScanMotion();

  return (
    <motion.div
      layoutId="scan-progress-badge"
      layout
      transition={reducedMotion ? { duration: 0.14 } : PROGRESS_SPRING}
      style={{ borderRadius: 9999 }}
      className="inline-flex whitespace-nowrap items-center gap-1.5 border border-[#465568] bg-[#465568] px-2.5 py-0.5 text-[10px] font-bold tracking-tight text-white shadow-[0_6px_16px_rgba(70,85,104,0.28)] dark:border-white/[0.18] dark:bg-white dark:text-[#0F141B] dark:shadow-[0_6px_18px_rgba(0,0,0,0.5)] transform-gpu"
    >
      <span className="h-1.5 w-1.5 rounded-full bg-[#10B981]" />
      <span>{step}/5</span>
      {metricChip && (
        <span className="border-l border-white/25 pl-1.5 font-semibold text-white/85 dark:border-[#0F141B]/15 dark:text-[#0F141B]/75">
          {metricChip}
        </span>
      )}
    </motion.div>
  );
}

/**
 * 3. Snappy Satellite Icon In & Out (`OrbitPopIcon`)
 */
export function OrbitPopIcon({
  children,
  delay = 0.24,
  originOffset = { x: 0, y: 8 },
  initialRotate = -18,
  exitRotate = 14,
  forceExit,
  className = "",
}: {
  children: React.ReactNode;
  delay?: number;
  originOffset?: { x?: number; y?: number };
  initialRotate?: number;
  exitRotate?: number;
  forceExit?: boolean;
  className?: string;
}) {
  const { isExitingStep, reducedMotion } = useScanMotion();
  const exiting = forceExit ?? isExitingStep;
  const ox = originOffset.x ?? 0;
  const oy = originOffset.y ?? 0;

  if (reducedMotion) {
    return (
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: exiting ? 0 : 1 }}
        transition={{ duration: 0.15 }}
        className={className}
      >
        {children}
      </motion.div>
    );
  }

  return (
    <motion.div
      initial={{
        scale: 0,
        opacity: 0,
        rotate: initialRotate,
        x: ox,
        y: oy,
      }}
      animate={
        exiting
          ? {
              scale: 0,
              opacity: 0,
              rotate: exitRotate,
              x: ox * 0.5,
              y: oy * 0.5,
              transition: { duration: 0.15, ease: SNAP_OUT_EASE },
            }
          : {
              scale: 1,
              opacity: 1,
              rotate: 0,
              x: 0,
              y: 0,
              transition: {
                ...ORBIT_POP_SPRING,
                opacity: { duration: 0.16, delay },
                delay,
              },
            }
      }
      className={`transform-gpu will-change-transform ${className}`}
    >
      {children}
    </motion.div>
  );
}

/**
 * 4A. Per-Letter Kinetic Title (`KineticStepTitle`):
 * Character-by-character elastic bounce (`y: 12 -> 0`, `scale: 0.7 -> 1`, `staggerChildren: 0.022`)
 * with theme-aware emerald `#10B981` → HomePulse slate `#465568` (light) / `#FFFFFF` (dark) flash wave.
 */
export function KineticStepTitle({
  text,
  className = "",
  delay = 0.04,
}: {
  text: string;
  className?: string;
  delay?: number;
}) {
  const reducedMotion = Boolean(useReducedMotion());
  const { theme } = useTheme();
  const settleColor = theme === "dark" ? "#FFFFFF" : "#465568";
  const chars = useMemo(() => Array.from(text), [text]);

  if (reducedMotion) {
    return <span className={`text-[#465568] dark:text-white ${className}`}>{text}</span>;
  }

  return (
    <motion.span
      key={`${text}-${theme}`}
      aria-label={text}
      initial="hidden"
      animate="visible"
      variants={{
        hidden: {},
        visible: {
          transition: {
            staggerChildren: 0.022,
            delayChildren: delay,
          },
        },
      }}
      className={`inline-flex items-baseline whitespace-nowrap ${className}`}
    >
      {chars.map((char, idx) => (
        <motion.span
          key={`${idx}-${char}`}
          aria-hidden="true"
          variants={{
            hidden: {
              y: 12,
              scale: 0.7,
              opacity: 0,
              color: "#10B981",
            },
            visible: {
              y: 0,
              scale: 1,
              opacity: 1,
              color: ["#10B981", "#34D399", settleColor],
              transition: {
                y: { type: "spring", stiffness: 460, damping: 22 },
                scale: { type: "spring", stiffness: 460, damping: 22 },
                opacity: { duration: 0.14 },
                color: { duration: 0.34, times: [0, 0.38, 1], ease: WHIP_EASE },
              },
            },
          }}
          className="inline-block will-change-transform"
        >
          {char === " " ? "\u00A0" : char}
        </motion.span>
      ))}
    </motion.span>
  );
}

const STEP_ORBIT_PAIR: Record<
  ScanStepNum,
  {
    left: React.ComponentType<{ className?: string; strokeWidth?: number }>;
    right: React.ComponentType<{ className?: string; strokeWidth?: number }>;
    diagonal: "bl-tr" | "tl-br";
  }
> = {
  1: { left: MapPin, right: Navigation, diagonal: "bl-tr" },
  2: { left: Sun, right: Compass, diagonal: "tl-br" },
  3: { left: Mic, right: AudioLines, diagonal: "bl-tr" },
  4: { left: Camera, right: ScanEye, diagonal: "tl-br" },
  5: { left: Wifi, right: Activity, diagonal: "bl-tr" },
};

/**
 * 4B. Tactile Stacked Step Pills (`StackedStepPills`)
 */
export function StackedStepPills({
  completedSteps,
  onSelectStep,
}: {
  completedSteps: Partial<Record<ScanStepNum, boolean>>;
  onSelectStep?: (target: ScanStepNum) => void;
}) {
  const { step, direction, reducedMotion } = useScanMotion();

  const stackOrder = useMemo(() => {
    const items: { num: ScanStepNum; depth: number }[] = [];
    for (let s = 1 as number; s <= step; s++) {
      const depth = step - s;
      if (depth <= 3) {
        items.push({ num: s as ScanStepNum, depth });
      }
    }
    return items.sort((a, b) => b.depth - a.depth);
  }, [step]);

  const pair = STEP_ORBIT_PAIR[step];
  const LeftIcon = pair.left;
  const RightIcon = pair.right;
  const isBlTr = pair.diagonal === "bl-tr";

  return (
    <div className="relative mx-auto mt-3 flex h-[60px] w-full max-w-[270px] items-start justify-center select-none">
      {/* Opposing-diagonal satellite micro-icon #1 */}
      <div
        className={`pointer-events-none absolute left-1 z-40 ${
          isBlTr ? "bottom-1.5" : "-top-1.5"
        }`}
      >
        <OrbitPopIcon
          key={`pill-orbit-l-${step}`}
          delay={0.21}
          originOffset={{ x: 18, y: isBlTr ? -10 : 10 }}
          initialRotate={-20}
          exitRotate={16}
        >
          <span className="flex h-7 w-7 items-center justify-center rounded-full border border-[#CBD5E1] bg-white text-[#059669] shadow-[0_8px_18px_rgba(70,85,104,0.14)] backdrop-blur-xl dark:border-white/[0.16] dark:bg-[#171E28]/95 dark:text-[#10B981] dark:shadow-[0_8px_20px_rgba(0,0,0,0.6)]">
            <LeftIcon className="h-3.5 w-3.5" strokeWidth={1.9} />
          </span>
        </OrbitPopIcon>
      </div>

      {/* Opposing-diagonal satellite micro-icon #2 */}
      <div
        className={`pointer-events-none absolute right-1 z-40 ${
          isBlTr ? "-top-1.5" : "bottom-1.5"
        }`}
      >
        <OrbitPopIcon
          key={`pill-orbit-r-${step}`}
          delay={0.28}
          originOffset={{ x: -18, y: isBlTr ? 10 : -10 }}
          initialRotate={20}
          exitRotate={-16}
        >
          <span className="flex h-7 w-7 items-center justify-center rounded-full border border-[#CBD5E1] bg-white text-[#465568] shadow-[0_8px_18px_rgba(70,85,104,0.14)] backdrop-blur-xl dark:border-white/[0.16] dark:bg-[#171E28]/95 dark:text-white/90 dark:shadow-[0_8px_20px_rgba(0,0,0,0.6)]">
            <RightIcon className="h-3.5 w-3.5" strokeWidth={1.9} />
          </span>
        </OrbitPopIcon>
      </div>

      {/* Tactile stacked pill deck */}
      {stackOrder.map(({ num, depth }) => {
        const isTop = depth === 0;
        const isDone = Boolean(completedSteps[num]);
        const targetY = depth * 7;
        const targetScale = 1 - depth * 0.05;
        const targetRotate = depth === 0 ? 0 : depth % 2 === 1 ? -1.6 : 1.6;
        const targetOpacity = isTop ? 1 : Math.max(0.45, 1 - depth * 0.22);

        return (
          <motion.button
            key={num}
            type="button"
            onClick={() => !isTop && onSelectStep?.(num)}
            tabIndex={isTop ? -1 : 0}
            aria-label={SCAN_STEP_LABELS[num]}
            initial={
              isTop && !reducedMotion
                ? {
                    y: direction > 0 ? -18 : 14,
                    scale: 1.08,
                    rotate: direction > 0 ? -2.4 : 2.4,
                    opacity: 0,
                  }
                : false
            }
            animate={{
              y: targetY,
              scale: targetScale,
              rotate: reducedMotion ? 0 : targetRotate,
              opacity: targetOpacity,
            }}
            transition={reducedMotion ? { duration: 0.14 } : CAMERA_SPRING}
            style={{ zIndex: 30 - depth }}
            className={`absolute top-1 flex h-10 min-w-[196px] items-center justify-center gap-2 rounded-full border px-5 text-[13px] font-semibold tracking-tight transform-gpu will-change-transform ${
              isTop
                ? "cursor-default border-[#CBD5E1] bg-white text-[#465568] shadow-[0_12px_28px_rgba(70,85,104,0.14)] backdrop-blur-xl dark:border-white/[0.18] dark:bg-[#171E28]/95 dark:text-white dark:shadow-[0_14px_34px_rgba(0,0,0,0.68),inset_0_1px_0_rgba(255,255,255,0.16)]"
                : "cursor-pointer border-[#E4E7EC] bg-[#F9FAFC] text-[#7B8796] shadow-[0_6px_16px_rgba(70,85,104,0.08)] hover:border-[#CBD5E1] dark:border-white/[0.10] dark:bg-[#121822]/90 dark:text-white/45 dark:shadow-[0_8px_20px_rgba(0,0,0,0.5)] dark:hover:border-white/20"
            }`}
          >
            {isTop ? (
              <>
                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#10B981] shadow-[0_0_10px_#10B981]" />
                <KineticStepTitle text={SCAN_STEP_LABELS[num]} />
                {isDone && (
                  <span className="ml-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-[#10B981]/18 text-[#059669] dark:text-[#10B981]">
                    <Check className="h-2.5 w-2.5" strokeWidth={2.6} />
                  </span>
                )}
              </>
            ) : (
              <span className="truncate">{SCAN_STEP_LABELS[num]}</span>
            )}
          </motion.button>
        );
      })}
    </div>
  );
}

/**
 * 5. Gravity Unstack Cascade Exit into `/report` (`CascadeExit`) with official HomePulse emblem lockup.
 */
export function CascadeExit({ active }: { active: boolean }) {
  const reducedMotion = Boolean(useReducedMotion());

  if (!active) return null;

  const cascadePills: ScanStepNum[] = [5, 4, 3, 2, 1];

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.16, ease: WHIP_EASE }}
      className="fixed inset-0 z-[80] flex flex-col items-center justify-center overflow-hidden bg-[#F4F4F4]/96 px-6 backdrop-blur-2xl dark:bg-[#0F141B]/96 sm:absolute sm:rounded-[38px]"
      aria-live="polite"
      role="status"
    >
      {/* Gravity Unstack Cascade of the 5 Step Pills */}
      {!reducedMotion && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 flex items-center justify-center"
        >
          {cascadePills.map((stepNum, index) => (
            <motion.div
              key={stepNum}
              initial={{
                y: index * 7 - 20,
                scale: 1 - index * 0.045,
                rotate: index === 0 ? 0 : index % 2 === 1 ? -1.6 : 1.6,
                opacity: 1,
                filter: "blur(0px)",
              }}
              animate={{
                y: 90 * (index + 1) + 120,
                scale: Math.max(0.78, 0.96 - index * 0.03),
                rotate: index % 2 === 0 ? -5.5 : 5.5,
                opacity: 0,
                filter: "blur(4px)",
              }}
              transition={{
                duration: 0.44,
                delay: 0.05 + index * 0.045,
                ease: GRAVITY_EASE,
              }}
              style={{ zIndex: 20 - index }}
              className="absolute flex h-11 min-w-[214px] items-center justify-center gap-2 rounded-full border border-[#CBD5E1] bg-white px-6 text-sm font-semibold text-[#465568] shadow-[0_14px_34px_rgba(70,85,104,0.16)] dark:border-white/[0.18] dark:bg-[#171E28]/95 dark:text-white dark:shadow-[0_14px_34px_rgba(0,0,0,0.65)] transform-gpu will-change-transform"
            >
              <span className="h-1.5 w-1.5 rounded-full bg-[#10B981]" />
              <span>{SCAN_STEP_LABELS[stepNum]}</span>
            </motion.div>
          ))}
        </div>
      )}

      {/* Official HomeInspector Emblem Lockup */}
      <motion.div
        initial={reducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.65, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={
          reducedMotion
            ? { duration: 0.2 }
            : { ...CAMERA_SPRING, delay: 0.28 }
        }
        className="relative z-30 flex flex-col items-center text-center"
      >
        <div className="relative flex h-24 w-24 items-center justify-center">
          {!reducedMotion && (
            <>
              <motion.span
                initial={{ scale: 0.72, opacity: 0.55 }}
                animate={{ scale: 1.65, opacity: 0 }}
                transition={{ duration: 0.75, delay: 0.3, ease: WHIP_EASE }}
                className="pointer-events-none absolute inset-0 rounded-[26px] border border-[#465568]/50 dark:border-[#10B981]/50"
              />
              <motion.span
                initial={{ scale: 0.8, opacity: 0.35 }}
                animate={{ scale: 2.05, opacity: 0 }}
                transition={{ duration: 0.9, delay: 0.38, ease: WHIP_EASE }}
                className="pointer-events-none absolute inset-0 rounded-[30px] border border-[#465568]/25 dark:border-white/20"
              />
            </>
          )}

          <motion.div
            initial={reducedMotion ? false : { rotate: -10 }}
            animate={{ rotate: 0 }}
            transition={{ ...CAMERA_SPRING, delay: 0.28 }}
            className="relative flex h-20 w-20 items-center justify-center rounded-[22px] border border-[#465568]/20 bg-[#465568] shadow-[0_24px_64px_rgba(70,85,104,0.34)] dark:border-white/15 dark:shadow-[0_24px_64px_rgba(0,0,0,0.6)]"
          >
            <HomeInspectorLogo variant="mark" tone="light" priority className="h-9 w-auto" />
          </motion.div>

          {!reducedMotion && (
            <motion.span
              initial={{ scale: 0, rotate: -24 }}
              animate={{ scale: 1, rotate: 0 }}
              transition={{ ...ORBIT_POP_SPRING, delay: 0.44 }}
              className="absolute right-0.5 top-0.5 flex h-7 w-7 items-center justify-center rounded-full border-2 border-[#F4F4F4] bg-[#10B981] text-white shadow-[0_6px_18px_rgba(16,185,129,0.45)] dark:border-[#0F141B] dark:text-[#0F141B]"
            >
              <Sparkles className="h-3.5 w-3.5" strokeWidth={2.2} />
            </motion.span>
          )}
        </div>

        <motion.div
          initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 10, scale: 0.94 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ ...CAMERA_SPRING, delay: 0.34 }}
          className="mt-5"
        >
          <HomeInspectorLogo variant="wordmark" priority className="h-5 w-auto max-w-[220px]" />
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.28, delay: 0.44, ease: WHIP_EASE }}
          className="mt-2.5 inline-flex items-center gap-2 text-xs text-[#5D6A7B] dark:text-slate-400"
        >
          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#10B981]" />
          <span>Génération du Diagnostic Home Score...</span>
        </motion.div>
      </motion.div>
    </motion.div>
  );
}
