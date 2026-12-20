"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  motion,
  useMotionValue,
  useReducedMotion,
  useSpring,
  useTransform,
} from "framer-motion";
import { Compass, Home, ScanLine } from "lucide-react";
import { triggerHaptic } from "@/lib/haptics";

const BAR_WIDTH = 348;
const BAR_HEIGHT = 64;
const BAR_RADIUS = 24;
const SIDE_PAD = 12;
const TAB_CENTERS = [
  SIDE_PAD + (BAR_WIDTH - SIDE_PAD * 2) / 6, // 66
  BAR_WIDTH / 2, // 174
  BAR_WIDTH - SIDE_PAD - (BAR_WIDTH - SIDE_PAD * 2) / 6, // 282
] as const;

const NOTCH_SPRING = {
  stiffness: 380,
  damping: 28,
  mass: 0.85,
};

const ORB_SPRING = {
  type: "spring" as const,
  stiffness: 380,
  damping: 26,
  mass: 0.8,
};

/**
 * Generates a continuous rounded-pill SVG path with a smooth cubic-Bézier
 * concave notch centered horizontally at `cx`.
 */
function buildLiquidNotchPath(cx: number): string {
  const w = BAR_WIDTH;
  const h = BAR_HEIGHT;
  const r = BAR_RADIUS;
  const halfNotch = 40;
  const depth = 28;
  const safeCx = Math.max(r + halfNotch + 2, Math.min(w - r - halfNotch - 2, cx));

  const leftStart = safeCx - halfNotch;
  const rightEnd = safeCx + halfNotch;

  return [
    `M ${r} 0`,
    `L ${leftStart.toFixed(2)} 0`,
    `C ${(safeCx - 23).toFixed(2)} 0 ${(safeCx - 22).toFixed(2)} ${depth} ${safeCx.toFixed(2)} ${depth}`,
    `C ${(safeCx + 22).toFixed(2)} ${depth} ${(safeCx + 23).toFixed(2)} 0 ${rightEnd.toFixed(2)} 0`,
    `L ${w - r} 0`,
    `A ${r} ${r} 0 0 1 ${w} ${r}`,
    `L ${w} ${h - r}`,
    `A ${r} ${r} 0 0 1 ${w - r} ${h}`,
    `L ${r} ${h}`,
    `A ${r} ${r} 0 0 1 0 ${h - r}`,
    `L 0 ${r}`,
    `A ${r} ${r} 0 0 1 ${r} 0`,
    "Z",
  ].join(" ");
}

const DOCK_ITEMS = [
  { href: "/", label: "Accueil", icon: Home },
  { href: "/scan", label: "Scanner", icon: ScanLine },
  { href: "/explore", label: "Explorer", icon: Compass },
] as const;

function routeToIndex(pathname: string): number {
  if (pathname === "/scan") return 1;
  if (pathname === "/explore") return 2;
  return 0;
}

export default function BottomDock() {
  const pathname = usePathname();
  const reducedMotion = Boolean(useReducedMotion());

  const routeIndex = routeToIndex(pathname);
  const [optimisticIndex, setOptimisticIndex] = useState<number>(routeIndex);

  useEffect(() => {
    setOptimisticIndex(routeIndex);
  }, [routeIndex]);

  const targetCx = useMotionValue<number>(TAB_CENTERS[optimisticIndex]);
  const springCx = useSpring(targetCx, NOTCH_SPRING);
  const notchPath = useTransform(springCx, (cx) => buildLiquidNotchPath(cx));
  const orbLeftPct = useTransform(springCx, (cx) => `${(cx / BAR_WIDTH) * 100}%`);

  useEffect(() => {
    const nextCx = TAB_CENTERS[optimisticIndex];
    if (reducedMotion) {
      targetCx.jump(nextCx);
      springCx.jump(nextCx);
    } else {
      targetCx.set(nextCx);
    }
  }, [optimisticIndex, reducedMotion, targetCx, springCx]);

  // Auto-hide on /scan, /report, /pitch, and print; visible on Accueil (/) and Explorer (/explore)
  const isVisible = pathname === "/" || pathname === "/explore";
  if (!isVisible) return null;

  const isExplore = pathname === "/explore";
  const ActiveIcon = DOCK_ITEMS[optimisticIndex].icon;

  return (
    <nav
      aria-label="Navigation principale"
      className={`pointer-events-none fixed inset-x-0 bottom-[max(0.85rem,env(safe-area-inset-bottom))] z-[520] px-3 print:hidden ${
        isExplore ? "lg:left-[58.333333%] lg:right-0" : ""
      }`}
    >
      <div className="pointer-events-auto relative mx-auto h-[88px] w-full max-w-[348px] select-none">
        {/* Elevated Floating Circular Orb synced directly with the Liquid Notch */}
        <motion.div
          aria-hidden="true"
          style={{ left: orbLeftPct }}
          className="pointer-events-none absolute top-[2px] z-20 -translate-x-1/2"
        >
          <motion.div
            key={optimisticIndex}
            initial={reducedMotion ? false : { scale: 0.78, y: 10 }}
            animate={{ scale: 1, y: 0 }}
            transition={reducedMotion ? { duration: 0 } : ORB_SPRING}
            className="flex h-[46px] w-[46px] items-center justify-center rounded-full bg-[#465568] text-white shadow-[0_12px_26px_rgba(70,85,104,0.42)] ring-[3px] ring-[#F4F4F4]/90 dark:bg-white dark:text-[#0F141B] dark:shadow-[0_12px_28px_rgba(0,0,0,0.65)] dark:ring-[#0F141B]/90"
          >
            <ActiveIcon className="h-[19px] w-[19px]" strokeWidth={2.15} />
          </motion.div>
        </motion.div>

        {/* Architectural Liquid Notch Bar (SVG Concave Cutout) */}
        <div className="absolute inset-x-0 bottom-0 h-[64px]">
          <svg
            viewBox={`0 0 ${BAR_WIDTH} ${BAR_HEIGHT}`}
            preserveAspectRatio="none"
            aria-hidden="true"
            className="h-full w-full overflow-visible drop-shadow-[0_14px_30px_rgba(43,54,69,0.16)] dark:drop-shadow-[0_18px_38px_rgba(0,0,0,0.72)]"
          >
            <motion.path
              d={notchPath}
              className="fill-white/95 stroke-[#CBD5E1] transition-colors dark:fill-[#171E28]/95 dark:stroke-white/[0.15]"
              strokeWidth={1.15}
            />
          </svg>

          {/* Interactive 3-Tab Overlay */}
          <div
            className="absolute inset-0 z-10 flex items-center"
            style={{ paddingLeft: `${SIDE_PAD}px`, paddingRight: `${SIDE_PAD}px` }}
          >
            {DOCK_ITEMS.map((item, idx) => {
              const Icon = item.icon;
              const isActive = optimisticIndex === idx;
              const isCurrentRoute = pathname === item.href;

              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={isCurrentRoute ? "page" : undefined}
                  onClick={() => {
                    triggerHaptic("tap");
                    setOptimisticIndex(idx);
                  }}
                  className="group relative flex h-full flex-1 flex-col items-center justify-end pb-2 text-center focus:outline-none"
                >
                  {/* Inactive icon sits cleanly inside the bar; active icon rises into the floating orb */}
                  <motion.span
                    animate={{
                      opacity: isActive ? 0 : 1,
                      y: isActive ? -10 : 0,
                      scale: isActive ? 0.65 : 1,
                    }}
                    transition={
                      reducedMotion
                        ? { duration: 0 }
                        : { type: "spring", stiffness: 420, damping: 30 }
                    }
                    className={`mb-0.5 flex h-6 w-6 items-center justify-center transition-colors ${
                      item.href === "/scan"
                        ? "text-[#465568] group-hover:text-[#2B3645] dark:text-slate-200 dark:group-hover:text-white"
                        : "text-[#5D6A7B] group-hover:text-[#2B3645] dark:text-slate-400 dark:group-hover:text-white"
                    }`}
                  >
                    <Icon className="h-[18px] w-[18px]" strokeWidth={1.85} />
                  </motion.span>

                  <span
                    className={`text-[10.5px] leading-none tracking-[-0.01em] transition-colors ${
                      isActive
                        ? "font-semibold text-[#465568] dark:text-white"
                        : "font-medium text-[#5D6A7B] group-hover:text-[#2B3645] dark:text-slate-400 dark:group-hover:text-slate-200"
                    }`}
                  >
                    {item.label}
                  </span>
                </Link>
              );
            })}
          </div>
        </div>
      </div>
    </nav>
  );
}
