"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { LayoutGroup, motion, useReducedMotion } from "framer-motion";
import { Compass, Home, ScanLine } from "lucide-react";

const DOCK_SPRING = {
  type: "spring" as const,
  stiffness: 420,
  damping: 32,
  mass: 0.8,
};

export default function BottomDock() {
  const pathname = usePathname();
  const reducedMotion = Boolean(useReducedMotion());

  // Show only on Accueil (/) and Explorer (/explore); hide on /scan, /report, /pitch, and print
  const isVisible = pathname === "/" || pathname === "/explore";
  if (!isVisible) return null;

  const isHome = pathname === "/";
  const isExplore = pathname === "/explore";

  return (
    <LayoutGroup id="homeinspector-bottom-dock">
      <nav
        aria-label="Navigation principale"
        className={`pointer-events-none fixed inset-x-0 bottom-[max(1rem,env(safe-area-inset-bottom))] z-[520] px-4 print:hidden ${
          isExplore ? "lg:left-[58.333333%] lg:right-0" : ""
        }`}
      >
        <div className="hp-glass-strong pointer-events-auto mx-auto flex w-full max-w-[352px] items-center justify-between gap-1.5 rounded-full p-1.5 shadow-[0_16px_42px_rgba(43,54,69,0.18)] dark:shadow-[0_18px_48px_rgba(0,0,0,0.68)] md:mx-auto md:max-w-sm">
          {/* Accueil (/) */}
          <Link
            href="/"
            aria-current={isHome ? "page" : undefined}
            className={`relative flex h-11 flex-1 items-center justify-center gap-1.5 rounded-full px-3 text-xs transition-colors ${
              isHome
                ? "font-semibold text-[#465568] dark:text-white"
                : "font-medium text-[#5D6A7B] hover:text-[#2B3645] dark:text-slate-400 dark:hover:text-white"
            }`}
          >
            {isHome && (
              <motion.span
                layoutId="dock-active-pill"
                transition={reducedMotion ? { duration: 0 } : DOCK_SPRING}
                className="absolute inset-0 rounded-full bg-[#465568]/[0.11] ring-1 ring-[#465568]/[0.14] dark:bg-white/[0.13] dark:ring-white/[0.14]"
              />
            )}
            <Home className="relative z-10 h-4 w-4 shrink-0" strokeWidth={isHome ? 2.1 : 1.75} />
            <span className="relative z-10">Accueil</span>
          </Link>

          {/* Scanner (/scan) — Elevated Primary Pill */}
          <Link
            href="/scan"
            className="relative flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-full bg-[#465568] px-5 text-xs font-semibold tracking-[-0.01em] text-white shadow-[0_8px_22px_rgba(70,85,104,0.34)] transition hover:bg-[#374454] active:scale-[0.97] dark:bg-white dark:text-[#0F141B] dark:shadow-[0_8px_22px_rgba(255,255,255,0.16)] dark:hover:bg-white/90"
          >
            <ScanLine className="h-4 w-4 shrink-0" strokeWidth={2.1} />
            <span>Scanner</span>
          </Link>

          {/* Explorer (/explore) */}
          <Link
            href="/explore"
            aria-current={isExplore ? "page" : undefined}
            className={`relative flex h-11 flex-1 items-center justify-center gap-1.5 rounded-full px-3 text-xs transition-colors ${
              isExplore
                ? "font-semibold text-[#465568] dark:text-white"
                : "font-medium text-[#5D6A7B] hover:text-[#2B3645] dark:text-slate-400 dark:hover:text-white"
            }`}
          >
            {isExplore && (
              <motion.span
                layoutId="dock-active-pill"
                transition={reducedMotion ? { duration: 0 } : DOCK_SPRING}
                className="absolute inset-0 rounded-full bg-[#465568]/[0.11] ring-1 ring-[#465568]/[0.14] dark:bg-white/[0.13] dark:ring-white/[0.14]"
              />
            )}
            <Compass
              className="relative z-10 h-4 w-4 shrink-0"
              strokeWidth={isExplore ? 2.1 : 1.75}
            />
            <span className="relative z-10">Explorer</span>
          </Link>
        </div>
      </nav>
    </LayoutGroup>
  );
}
