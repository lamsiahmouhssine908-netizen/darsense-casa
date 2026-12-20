"use client";

import { ReactNode, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  animate,
  motion,
  PanInfo,
  useMotionValue,
  useReducedMotion,
  useTransform,
} from "framer-motion";
import { ArrowUpRight, ChevronLeft, ChevronRight } from "lucide-react";
import { triggerHaptic } from "@/lib/haptics";

export interface SwipeCardItem {
  id: string;
  title: string;
  subtitle?: string;
  description?: string;
  badgeLabel?: string;
  metricLabel: string;
  metricDotClass?: string;
  secondaryPill?: string;
  href?: string;
  categoryIcon?: ReactNode;
}

interface SwipeCardDeckProps {
  items: SwipeCardItem[];
  activeIndex?: number;
  onActiveChange?: (item: SwipeCardItem, index: number) => void;
  onSelectCard?: (item: SwipeCardItem) => void;
  className?: string;
}

const DECK_SPRING = {
  type: "spring" as const,
  stiffness: 360,
  damping: 28,
  mass: 0.85,
};

interface TopCardProps {
  item: SwipeCardItem;
  canSwipe: boolean;
  reducedMotion: boolean;
  onDismiss: (direction: -1 | 1) => void;
  onSelectCard?: (item: SwipeCardItem) => void;
  indexLabel: string;
}

function SwipeableTopCard({
  item,
  canSwipe,
  reducedMotion,
  onDismiss,
  onSelectCard,
  indexLabel,
}: TopCardProps) {
  const x = useMotionValue(0);
  const rotate = useTransform(x, [-220, 0, 220], reducedMotion ? [0, 0, 0] : [-13, 0, 13]);
  const opacity = useTransform(x, [-280, -150, 0, 150, 280], [0.45, 0.92, 1, 0.92, 0.45]);
  const dismissingRef = useRef(false);

  const handleDragEnd = (_event: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
    if (!canSwipe || dismissingRef.current) return;

    const offsetThreshold = 82;
    const velocityThreshold = 420;
    const shouldDismiss =
      Math.abs(info.offset.x) > offsetThreshold || Math.abs(info.velocity.x) > velocityThreshold;

    if (shouldDismiss) {
      dismissingRef.current = true;
      const dir: -1 | 1 =
        Math.abs(info.velocity.x) > 120
          ? info.velocity.x >= 0
            ? 1
            : -1
          : info.offset.x >= 0
          ? 1
          : -1;
      triggerHaptic("tap");

      if (reducedMotion) {
        onDismiss(dir);
        return;
      }

      animate(x, dir * 360, {
        duration: 0.2,
        ease: [0.32, 0, 0.67, 0],
        onComplete: () => {
          onDismiss(dir);
        },
      });
    } else {
      animate(x, 0, {
        type: "spring",
        stiffness: 420,
        damping: 28,
      });
    }
  };

  return (
    <motion.div
      style={{ x, rotate, opacity, zIndex: 30, touchAction: "pan-y" }}
      initial={reducedMotion ? false : { scale: 0.94, y: 12, opacity: 0.85 }}
      animate={{ scale: 1, y: 0, opacity: 1 }}
      transition={reducedMotion ? { duration: 0 } : DECK_SPRING}
      drag={canSwipe && !reducedMotion ? "x" : false}
      dragConstraints={{ left: 0, right: 0 }}
      dragElastic={0.84}
      onDragEnd={handleDragEnd}
      whileDrag={reducedMotion ? undefined : { scale: 1.015, cursor: "grabbing" }}
      className="absolute inset-0 cursor-grab select-none rounded-[26px] border border-[#CBD5E1] bg-white p-5 shadow-[0_18px_44px_rgba(43,54,69,0.14)] ring-1 ring-[#465568]/[0.08] will-change-transform dark:border-white/[0.16] dark:bg-[#171E28] dark:shadow-[0_22px_50px_rgba(0,0,0,0.62)] dark:ring-white/[0.06]"
    >
      <div className="flex h-full flex-col justify-between">
        {/* Top Row: Category Icon + Neighborhood Badge + Circular Action Arrow */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-[#E4E7EC] bg-[#F9FAFC] text-[#465568] dark:border-white/[0.12] dark:bg-white/[0.06] dark:text-white">
              {item.categoryIcon}
            </div>
            <div className="min-w-0">
              {item.badgeLabel && (
                <div className="truncate text-[11px] font-semibold uppercase tracking-[0.06em] text-[#5D6A7B] dark:text-slate-400">
                  {item.badgeLabel}
                </div>
              )}
              <div className="tabular-nums text-[10px] font-medium text-[#7B8796] dark:text-slate-500">
                {indexLabel}
              </div>
            </div>
          </div>

          {item.href ? (
            <Link
              href={item.href}
              aria-label={`Ouvrir le diagnostic pour ${item.title}`}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => {
                triggerHaptic("tap");
                onSelectCard?.(item);
              }}
              className="group flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#465568] text-white shadow-[0_8px_18px_rgba(70,85,104,0.28)] transition hover:bg-[#374454] active:scale-95 dark:bg-white dark:text-[#0F141B] dark:shadow-none dark:hover:bg-white/90"
            >
              <ArrowUpRight
                className="h-4 w-4 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
                strokeWidth={2.2}
              />
            </Link>
          ) : (
            <button
              type="button"
              aria-label={`Sélectionner ${item.title}`}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => {
                triggerHaptic("tap");
                onSelectCard?.(item);
              }}
              className="group flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#465568] text-white shadow-[0_8px_18px_rgba(70,85,104,0.28)] transition hover:bg-[#374454] active:scale-95 dark:bg-white dark:text-[#0F141B] dark:shadow-none dark:hover:bg-white/90"
            >
              <ArrowUpRight
                className="h-4 w-4 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
                strokeWidth={2.2}
              />
            </button>
          )}
        </div>

        {/* Middle: High-Contrast Title & Key Strength */}
        <div className="my-2 min-w-0">
          <h3 className="line-clamp-2 text-[17px] font-bold leading-snug tracking-[-0.015em] text-[#2B3645] dark:text-white">
            {item.title}
          </h3>
          {item.subtitle && (
            <p className="mt-1 truncate text-xs text-[#5D6A7B] dark:text-slate-400">
              {item.subtitle}
            </p>
          )}
          {item.description && (
            <p className="mt-2 line-clamp-1 text-xs font-medium text-[#465568] dark:text-slate-300">
              {item.description}
            </p>
          )}
        </div>

        {/* Bottom: Key Metric Pill & Secondary Telemetry Pill */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E4E7EC] pt-3 dark:border-white/[0.08]">
          <span className="tabular-nums inline-flex items-center gap-1.5 rounded-full border border-[#CBD5E1] bg-[#F9FAFC] px-3 py-1 text-xs font-bold text-[#2B3645] dark:border-white/[0.14] dark:bg-white/[0.07] dark:text-white">
            {item.metricDotClass && (
              <span className={`h-2 w-2 rounded-full ${item.metricDotClass}`} />
            )}
            <span>{item.metricLabel}</span>
          </span>

          {item.secondaryPill && (
            <span className="tabular-nums rounded-full border border-[#E4E7EC] bg-[#F4F4F4] px-2.5 py-1 text-[11px] font-semibold text-[#465568] dark:border-white/[0.10] dark:bg-white/[0.05] dark:text-slate-300">
              {item.secondaryPill}
            </span>
          )}
        </div>
      </div>
    </motion.div>
  );
}

export default function SwipeCardDeck({
  items,
  activeIndex,
  onActiveChange,
  onSelectCard,
  className = "",
}: SwipeCardDeckProps) {
  const reducedMotion = Boolean(useReducedMotion());
  const [internalIndex, setInternalIndex] = useState(0);

  const count = items.length;
  const currentIndex =
    typeof activeIndex === "number" && count > 0
      ? ((activeIndex % count) + count) % count
      : count > 0
      ? ((internalIndex % count) + count) % count
      : 0;

  useEffect(() => {
    if (count > 0 && internalIndex >= count) {
      setInternalIndex(0);
    }
  }, [count, internalIndex]);

  const goToIndex = useCallback(
    (nextIdx: number) => {
      if (count === 0) return;
      const wrapped = ((nextIdx % count) + count) % count;
      setInternalIndex(wrapped);
      onActiveChange?.(items[wrapped], wrapped);
    },
    [count, items, onActiveChange]
  );

  const handleAdvance = useCallback(
    (step: -1 | 1) => {
      if (count <= 1) return;
      triggerHaptic("tap");
      goToIndex(currentIndex + step);
    },
    [count, currentIndex, goToIndex]
  );

  if (count === 0) return null;

  // Build up to 3 layered cards (back-to-front: depth 2 -> depth 1 -> depth 0)
  const visibleDepths = count >= 3 ? [2, 1, 0] : count === 2 ? [1, 0] : [0];

  return (
    <div className={`w-full ${className}`}>
      {/* 3D Perspective Card Stack Stage */}
      <div
        className="relative mx-auto h-[228px] w-full max-w-[380px]"
        style={{ perspective: "1100px" }}
      >
        {visibleDepths.map((depth) => {
          const itemIndex = (currentIndex + depth) % count;
          const item = items[itemIndex];

          if (depth === 0) {
            return (
              <SwipeableTopCard
                key={`${item.id}-${currentIndex}`}
                item={item}
                canSwipe={count > 1}
                reducedMotion={reducedMotion}
                onDismiss={() => goToIndex(currentIndex + 1)}
                onSelectCard={onSelectCard}
                indexLabel={`Carte ${currentIndex + 1} / ${count}`}
              />
            );
          }

          const depthScale = depth === 1 ? 0.94 : 0.88;
          const depthY = depth === 1 ? 12 : 24;
          const depthRotate = reducedMotion ? 0 : depth === 1 ? -2.5 : 2.5;
          const depthOpacity = depth === 1 ? 0.86 : 0.64;

          return (
            <motion.div
              key={`${item.id}-bg-${depth}`}
              aria-hidden="true"
              initial={false}
              animate={{
                scale: depthScale,
                y: depthY,
                rotate: depthRotate,
                opacity: depthOpacity,
              }}
              transition={reducedMotion ? { duration: 0 } : DECK_SPRING}
              style={{ zIndex: 30 - depth * 10 }}
              className="pointer-events-none absolute inset-0 rounded-[26px] border border-[#CBD5E1] bg-white/95 p-5 shadow-[0_12px_28px_rgba(43,54,69,0.09)] dark:border-white/[0.12] dark:bg-[#171E28]/90 dark:shadow-[0_14px_32px_rgba(0,0,0,0.45)]"
            >
              <div className="flex items-center justify-between opacity-55">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-10 w-10 items-center justify-center rounded-2xl border border-[#E4E7EC] bg-[#F9FAFC] text-[#465568] dark:border-white/[0.10] dark:bg-white/[0.05] dark:text-slate-300">
                    {item.categoryIcon}
                  </div>
                  <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#5D6A7B] dark:text-slate-400">
                    {item.badgeLabel}
                  </div>
                </div>
                <span className="tabular-nums rounded-full border border-[#E4E7EC] bg-[#F9FAFC] px-2.5 py-0.5 text-[11px] font-semibold text-[#5D6A7B] dark:border-white/[0.10] dark:bg-white/[0.05] dark:text-slate-300">
                  {item.metricLabel}
                </span>
              </div>
              <div className="mt-4 line-clamp-1 text-base font-bold text-[#2B3645]/60 dark:text-white/55">
                {item.title}
              </div>
            </motion.div>
          );
        })}
      </div>

      {/* Pagination Dots & Desktop Tap-to-Advance Controls */}
      {count > 1 && (
        <div className="mx-auto mt-8 flex max-w-[380px] items-center justify-between gap-3 px-1">
          <button
            type="button"
            onClick={() => handleAdvance(-1)}
            aria-label="Carte précédente"
            className="flex h-9 w-9 items-center justify-center rounded-full border border-[#CBD5E1] bg-white text-[#465568] shadow-sm transition hover:border-[#465568]/50 hover:bg-[#F9FAFC] active:scale-95 dark:border-white/[0.14] dark:bg-[#171E28] dark:text-white dark:shadow-none dark:hover:border-white/30"
          >
            <ChevronLeft className="h-4 w-4" strokeWidth={2} />
          </button>

          <div className="flex flex-col items-center gap-1.5">
            <div className="flex items-center justify-center gap-1.5">
              {items.slice(0, 10).map((item, idx) => (
                <button
                  key={`deck-dot-${item.id}`}
                  type="button"
                  onClick={() => {
                    triggerHaptic("tap");
                    goToIndex(idx);
                  }}
                  aria-label={`Afficher ${item.title}`}
                  className={`h-1.5 rounded-full transition-all ${
                    idx === currentIndex
                      ? "w-5 bg-[#465568] dark:bg-white"
                      : "w-1.5 bg-[#CBD5E1] hover:bg-[#94A3B8] dark:bg-white/25 dark:hover:bg-white/50"
                  }`}
                />
              ))}
            </div>
            <span className="text-[10px] font-medium text-[#7B8796] dark:text-slate-400">
              Glissez une carte ou cliquez pour parcourir
            </span>
          </div>

          <button
            type="button"
            onClick={() => handleAdvance(1)}
            aria-label="Carte suivante"
            className="flex h-9 w-9 items-center justify-center rounded-full border border-[#CBD5E1] bg-white text-[#465568] shadow-sm transition hover:border-[#465568]/50 hover:bg-[#F9FAFC] active:scale-95 dark:border-white/[0.14] dark:bg-[#171E28] dark:text-white dark:shadow-none dark:hover:border-white/30"
          >
            <ChevronRight className="h-4 w-4" strokeWidth={2} />
          </button>
        </div>
      )}
    </div>
  );
}
