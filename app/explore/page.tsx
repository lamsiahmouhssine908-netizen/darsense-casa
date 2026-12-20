"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { motion, useReducedMotion } from "framer-motion";
import {
  ArrowLeft,
  ArrowUpRight,
  Droplets,
  Layers,
  List,
  Loader2,
  Sparkles,
  Sun,
  Volume2,
  Wifi,
  X,
} from "lucide-react";
import {
  computeDeterministicHealthMatch,
  HEALTH_PROFILES,
  HealthProfileId,
  PropertyScan,
} from "@/lib/types";
import { fetchAllScans, subscribeToLiveScans } from "@/lib/storage";
import { triggerHaptic } from "@/lib/haptics";
import HomeInspectorLogo from "@/components/HomeInspectorLogo";
import ThemeToggle from "@/components/ThemeToggle";
import SwipeCardDeck, { SwipeCardItem } from "@/components/SwipeCardDeck";

const CasaMap = dynamic(() => import("@/components/CasaMap"), {
  ssr: false,
  loading: () => (
    <div className="flex h-[46vh] min-h-[340px] w-full items-center justify-center bg-[#E4E7EC] text-xs text-[#5D6A7B] dark:bg-[#171E28] dark:text-white/45 sm:h-[440px] lg:h-[100dvh]">
      Chargement de la carte...
    </div>
  ),
});

function getKeyStrength(scan: PropertyScan): string {
  const wallLabel =
    scan.wall.humidityRisk < 25
      ? `Murs sains · ${scan.wall.humidityRisk}% hum.`
      : scan.wall.humidityRisk <= 50
      ? `Humidité modérée · ${scan.wall.humidityRisk}%`
      : `Humidité élevée · ${scan.wall.humidityRisk}%`;

  const candidates = [
    { score: scan.solar.solarScore, label: `Ensoleillé · ${scan.solar.sunHoursWinter}h/j` },
    {
      score: scan.acoustic.acousticScore,
      label: `Calme · ${scan.acoustic.leqDb ?? scan.acoustic.ambientDb} ${
        scan.acoustic.weighting === "dBA" ? "dBA" : "dB"
      }`,
    },
    { score: scan.wall.wallScore, label: wallLabel },
    {
      score: scan.network.networkScore,
      label: `Réseau · ${Math.round(scan.network.downloadMbps)} Mbps`,
    },
  ];
  candidates.sort((a, b) => b.score - a.score);
  return candidates[0].label;
}

function getDominantCategoryIcon(scan: PropertyScan) {
  const scores = [
    { key: "solar", score: scan.solar.solarScore },
    { key: "acoustic", score: scan.acoustic.acousticScore },
    { key: "wall", score: scan.wall.wallScore },
    { key: "network", score: scan.network.networkScore },
  ].sort((a, b) => b.score - a.score);

  switch (scores[0].key) {
    case "solar":
      return <Sun className="h-4 w-4 text-amber-500 dark:text-amber-300" strokeWidth={2} />;
    case "acoustic":
      return <Volume2 className="h-4 w-4 text-[#10B981]" strokeWidth={2} />;
    case "wall":
      return <Droplets className="h-4 w-4 text-sky-500 dark:text-sky-300" strokeWidth={2} />;
    default:
      return <Wifi className="h-4 w-4 text-[#465568] dark:text-slate-200" strokeWidth={2} />;
  }
}

export default function ExplorePage() {
  const reducedMotion = Boolean(useReducedMotion());
  const [scans, setScans] = useState<PropertyScan[]>([]);
  const [filterProfile, setFilterProfile] = useState<HealthProfileId>("standard");
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [aiExplanation, setAiExplanation] = useState<string | null>(null);
  const [customOrder, setCustomOrder] = useState<string[] | null>(null);
  const [aiEngine, setAiEngine] = useState<"gemini" | "oms-fallback" | null>(null);
  const [livePing, setLivePing] = useState<string | null>(null);

  // Toggleable view mode: Liste vs Mode Cartes 3D (SwipeCardDeck synced with CasaMap)
  const [viewMode, setViewMode] = useState<"list" | "cards">("list");
  const [deckIndex, setDeckIndex] = useState(0);

  // Hover & selection sync between apartment cards and CasaMap
  const [hoveredCardId, setHoveredCardId] = useState<string | null>(null);
  const [selectedCardId, setSelectedCardId] = useState<string | null>(null);
  const [mapFocusId, setMapFocusId] = useState<string | null>(null);
  const hoverTimerRef = useRef<number | null>(null);

  useEffect(() => {
    let mounted = true;
    fetchAllScans().then((data) => {
      if (mounted) setScans(data);
    });

    const unsubscribe = subscribeToLiveScans((newScan) => {
      setScans((prev) => [newScan, ...prev.filter((s) => s.id !== newScan.id)]);
      setLivePing(`Nouveau scan : ${newScan.neighborhood}`);
      setTimeout(() => setLivePing(null), 6000);
    });

    return () => {
      mounted = false;
      unsubscribe();
      if (hoverTimerRef.current !== null) {
        window.clearTimeout(hoverTimerRef.current);
      }
    };
  }, []);

  const scheduleMapFocus = (scanId: string | null) => {
    if (hoverTimerRef.current !== null) {
      window.clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
    if (!scanId) {
      setMapFocusId(selectedCardId);
      return;
    }
    hoverTimerRef.current = window.setTimeout(() => {
      setMapFocusId(scanId);
      hoverTimerRef.current = null;
    }, 110);
  };

  const handleAiSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim()) return;
    setSearching(true);
    try {
      const res = await fetch("/api/ai-search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query, scans }),
      });
      const data = await res.json();
      if (data.profile) setFilterProfile(data.profile);
      if (data.explanation) setAiExplanation(data.explanation);
      if (data.engine) setAiEngine(data.engine);
      if (Array.isArray(data.recommendedIds) && data.recommendedIds.length > 0) {
        setCustomOrder(data.recommendedIds);
        setDeckIndex(0);
        setSelectedCardId(data.recommendedIds[0]);
        setMapFocusId(data.recommendedIds[0]);
      }
    } finally {
      setSearching(false);
    }
  };

  const ranked = useMemo(
    () =>
      scans
        .map((s) => ({
          scan: s,
          evalResult: computeDeterministicHealthMatch(
            s.solar,
            s.acoustic,
            s.wall,
            s.network,
            filterProfile
          ),
        }))
        .sort((a, b) => {
          if (customOrder) {
            const ia = customOrder.indexOf(a.scan.id);
            const ib = customOrder.indexOf(b.scan.id);
            if (ia !== -1 && ib !== -1) return ia - ib;
          }
          return b.evalResult.personalMatchScore - a.evalResult.personalMatchScore;
        }),
    [scans, filterProfile, customOrder]
  );

  const deckItems = useMemo<SwipeCardItem[]>(
    () =>
      ranked.map(({ scan, evalResult }) => {
        const score = evalResult.personalMatchScore;
        const dotColor =
          score >= 72 ? "bg-[#10B981]" : score >= 50 ? "bg-[#F59E0B]" : "bg-[#EF4444]";
        const humRange = scan.wall.humidityRange;
        const secondaryPill = humRange
          ? `Hum. ${humRange[0]}–${humRange[1]}%`
          : `${scan.acoustic.leqDb ?? scan.acoustic.ambientDb} ${
              scan.acoustic.weighting === "dBA" ? "dBA" : "dB"
            }`;

        return {
          id: scan.id,
          badgeLabel: scan.neighborhood,
          title: scan.title,
          subtitle: `${scan.solar.orientation} · ${scan.solar.sunHoursWinter}h/j hiver`,
          description: getKeyStrength(scan),
          metricLabel: `Score ${score}/100`,
          metricDotClass: dotColor,
          secondaryPill,
          href: `/report?id=${scan.id}`,
          categoryIcon: getDominantCategoryIcon(scan),
        };
      }),
    [ranked]
  );

  const handleToggleViewMode = (nextMode: "list" | "cards") => {
    if (nextMode === viewMode) return;
    triggerHaptic("tap");
    setViewMode(nextMode);
    if (nextMode === "cards" && ranked.length > 0) {
      const clampedIdx = Math.min(deckIndex, ranked.length - 1);
      const topScan = ranked[clampedIdx]?.scan;
      if (topScan) {
        setDeckIndex(clampedIdx);
        setSelectedCardId(topScan.id);
        setMapFocusId(topScan.id);
      }
    }
  };

  const activeHighlightId = mapFocusId ?? selectedCardId ?? customOrder?.[0] ?? null;
  const activeVisualId = hoveredCardId ?? selectedCardId ?? customOrder?.[0] ?? null;

  const searchForm = (
    <form
      onSubmit={handleAiSearch}
      className="flex h-11 flex-1 items-center gap-2 rounded-full border border-[#CBD5E1] bg-white/92 pl-4 pr-1.5 shadow-[0_8px_24px_rgba(43,54,69,0.12)] backdrop-blur-xl dark:border-white/[0.16] dark:bg-[#0F141B]/82 dark:shadow-none"
    >
      <input
        type="text"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Chercher en Darija ou FR..."
        className="w-full min-w-0 bg-transparent text-xs text-[#2B3645] placeholder:text-[#7B8796] focus:outline-none dark:text-white dark:placeholder:text-white/45"
      />
      {query && (
        <button
          type="button"
          onClick={() => {
            setQuery("");
            setCustomOrder(null);
            setAiExplanation(null);
            setAiEngine(null);
          }}
          aria-label="Effacer"
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[#7B8796] hover:text-[#2B3645] dark:text-white/50 dark:hover:text-white"
        >
          <X className="h-3.5 w-3.5" strokeWidth={1.75} />
        </button>
      )}
      <button
        type="submit"
        disabled={searching}
        aria-label="Recherche IA"
        className="flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-[#465568] px-3.5 text-xs font-semibold text-white transition hover:bg-[#374454] disabled:opacity-60 dark:bg-white dark:text-[#0F141B] dark:hover:bg-white/90"
      >
        {searching ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.75} />
        ) : (
          <Sparkles className="h-3.5 w-3.5" strokeWidth={1.75} />
        )}
        <span>IA</span>
      </button>
    </form>
  );

  return (
    <div className="min-h-[100dvh] w-full overflow-x-hidden bg-[#F4F4F4] pb-32 text-[#2B3645] transition-colors dark:bg-[#0F141B] dark:text-white lg:flex lg:h-[100dvh] lg:overflow-hidden lg:pb-0">
      {/* LEFT PANE (Mobile: Full-Bleed Top Map | Desktop lg: 7/12 Full-Height Interactive Map) */}
      <div className="relative w-full lg:h-full lg:w-7/12 lg:shrink-0">
        <CasaMap
          items={ranked}
          highlightedId={activeHighlightId}
          className="h-[46vh] min-h-[340px] w-full sm:h-[440px] lg:h-[100dvh]"
        />

        {/* Subtle bottom fade from map into theme canvas on mobile only */}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 z-[400] h-16 bg-gradient-to-t from-[#F4F4F4] to-transparent dark:from-[#0F141B] lg:hidden" />

        {/* Mobile Floating Top Bar: Back + Frosted AI Search Pill + Theme Toggle */}
        <div className="absolute inset-x-0 top-4 z-[500] mx-auto flex max-w-2xl items-center gap-2 px-4 lg:hidden">
          <Link
            href="/"
            aria-label="Retour à l'accueil"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-[#CBD5E1] bg-white/88 text-[#465568] shadow-[0_8px_24px_rgba(43,54,69,0.14)] backdrop-blur-xl transition hover:bg-white active:scale-95 dark:border-white/[0.16] dark:bg-[#0F141B]/78 dark:text-white dark:shadow-none dark:hover:bg-[#0F141B]/92"
          >
            <ArrowLeft className="h-[18px] w-[18px]" strokeWidth={1.75} />
          </Link>

          {searchForm}

          <ThemeToggle />
        </div>

        {/* Desktop Floating Top-Left Back Pill + Live Map Badge */}
        <div className="pointer-events-none absolute left-4 top-4 z-[500] hidden items-center gap-2.5 lg:flex">
          <Link
            href="/"
            aria-label="Retour à l'accueil"
            className="pointer-events-auto flex h-10 w-10 items-center justify-center rounded-full border border-[#CBD5E1] bg-white/90 text-[#465568] shadow-[0_8px_24px_rgba(43,54,69,0.14)] backdrop-blur-xl transition hover:bg-white active:scale-95 dark:border-white/[0.16] dark:bg-[#0F141B]/82 dark:text-white dark:shadow-none dark:hover:bg-[#0F141B]/95"
          >
            <ArrowLeft className="h-[18px] w-[18px]" strokeWidth={1.75} />
          </Link>
          <div className="hp-glass-strong inline-flex items-center gap-2 rounded-full px-3.5 py-2 text-xs font-semibold text-[#465568] dark:text-white">
            <span className="h-1.5 w-1.5 rounded-full bg-[#10B981]" />
            <span>Casablanca · Carte certifiée</span>
          </div>
        </div>

        {/* Live Realtime Ping */}
        {livePing && (
          <div className="absolute inset-x-0 bottom-14 z-[500] flex justify-center px-4 lg:bottom-20">
            <div className="inline-flex items-center gap-2 rounded-full border border-[#CBD5E1] bg-white/92 px-3.5 py-1.5 text-xs font-medium text-[#2B3645] shadow-lg backdrop-blur-xl dark:border-white/[0.16] dark:bg-[#0F141B]/88 dark:text-white">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#10B981]" />
              <span>{livePing}</span>
            </div>
          </div>
        )}
      </div>

      {/* RIGHT PANE (Mobile: Below Map | Desktop lg: 5/12 Scrollable Panel with Sticky Search & Filters) */}
      <div className="w-full lg:flex lg:h-full lg:w-5/12 lg:flex-col lg:overflow-y-auto lg:border-l lg:border-[#CBD5E1] lg:bg-[#F4F4F4] dark:lg:border-white/[0.10] dark:lg:bg-[#0F141B]">
        {/* Sticky Top Header on Desktop (Search, Brand & Profile Filters) */}
        <div className="mx-auto w-full max-w-2xl space-y-3.5 px-4 pt-3 lg:sticky lg:top-0 lg:z-20 lg:max-w-none lg:border-b lg:border-[#E4E7EC] lg:bg-[#F4F4F4]/92 lg:px-5 lg:pb-4 lg:pt-5 lg:backdrop-blur-xl dark:lg:border-white/[0.08] dark:lg:bg-[#0F141B]/92">
          {/* Official HomeInspector Header Strip + Mode Toggle */}
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <HomeInspectorLogo variant="lockup" className="h-5 w-auto max-w-[175px]" />

            <div className="flex items-center gap-2">
              {/* Toggleable Mode Liste / Mode Cartes 3D */}
              <div
                role="tablist"
                aria-label="Mode d'affichage"
                className="inline-flex items-center rounded-full border border-[#CBD5E1] bg-white p-0.5 shadow-sm dark:border-white/[0.12] dark:bg-[#171E28] dark:shadow-none"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={viewMode === "list"}
                  onClick={() => handleToggleViewMode("list")}
                  className={`relative inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                    viewMode === "list"
                      ? "text-white dark:text-[#0F141B]"
                      : "text-[#5D6A7B] hover:text-[#2B3645] dark:text-slate-300 dark:hover:text-white"
                  }`}
                >
                  {viewMode === "list" && (
                    <motion.span
                      layoutId="explore-view-mode"
                      transition={
                        reducedMotion
                          ? { duration: 0 }
                          : { type: "spring", stiffness: 420, damping: 30 }
                      }
                      className="absolute inset-0 rounded-full bg-[#465568] dark:bg-white"
                    />
                  )}
                  <List className="relative z-10 h-3 w-3" strokeWidth={2.1} />
                  <span className="relative z-10">Liste</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={viewMode === "cards"}
                  onClick={() => handleToggleViewMode("cards")}
                  className={`relative inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                    viewMode === "cards"
                      ? "text-white dark:text-[#0F141B]"
                      : "text-[#5D6A7B] hover:text-[#2B3645] dark:text-slate-300 dark:hover:text-white"
                  }`}
                >
                  {viewMode === "cards" && (
                    <motion.span
                      layoutId="explore-view-mode"
                      transition={
                        reducedMotion
                          ? { duration: 0 }
                          : { type: "spring", stiffness: 420, damping: 30 }
                      }
                      className="absolute inset-0 rounded-full bg-[#465568] dark:bg-white"
                    />
                  )}
                  <Layers className="relative z-10 h-3 w-3" strokeWidth={2.1} />
                  <span className="relative z-10">Cartes 3D</span>
                </button>
              </div>

              <span className="tabular-nums hidden rounded-full border border-[#CBD5E1] bg-white px-2.5 py-0.5 text-[11px] font-semibold text-[#5D6A7B] dark:border-white/[0.12] dark:bg-[#171E28] dark:text-slate-300 sm:inline-flex">
                {ranked.length}
              </span>
              <div className="hidden lg:block">
                <ThemeToggle size="sm" />
              </div>
            </div>
          </div>

          {/* Desktop Frosted AI Search Bar */}
          <div className="hidden lg:flex">{searchForm}</div>

          {/* Profile Filter Pills */}
          <div className="no-scrollbar flex items-center gap-2 overflow-x-auto pb-0.5 lg:flex-wrap lg:overflow-visible">
            {HEALTH_PROFILES.map((p) => (
              <button
                key={p.id}
                type="button"
                aria-pressed={filterProfile === p.id}
                onClick={() => {
                  setFilterProfile(p.id);
                  setCustomOrder(null);
                  setAiExplanation(null);
                  setAiEngine(null);
                  setDeckIndex(0);
                }}
                className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-medium transition active:scale-[0.98] ${
                  filterProfile === p.id
                    ? "bg-[#465568] font-semibold text-white shadow-sm dark:bg-white dark:text-[#0F141B]"
                    : "border border-[#CBD5E1] bg-white text-[#5D6A7B] hover:border-[#465568]/45 hover:text-[#2B3645] dark:border-white/[0.12] dark:bg-[#171E28] dark:text-slate-300 dark:hover:text-white"
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        {/* Scrollable Cards List or 3D Swipeable Card Deck */}
        <div className="mx-auto w-full max-w-2xl space-y-3.5 px-4 pt-3 lg:max-w-none lg:px-5 lg:pb-32 lg:pt-4">
          {/* AI Match Explanation (only when active) */}
          {aiExplanation && (
            <div className="hp-glass rounded-2xl px-4 py-3 text-xs leading-relaxed text-[#2B3645] dark:text-slate-200">
              <div className="mb-1 inline-flex items-center gap-1.5 text-[11px] font-medium text-[#5D6A7B] dark:text-slate-400">
                {aiEngine === "gemini" && <span className="h-1.5 w-1.5 rounded-full bg-[#10B981]" />}
                <span>{aiEngine === "gemini" ? "IA Gemini Active" : "Moteur OMS"}</span>
              </div>
              <p>{aiExplanation}</p>
            </div>
          )}

          {viewMode === "cards" ? (
            <div className="py-2">
              <SwipeCardDeck
                items={deckItems}
                activeIndex={deckIndex}
                onActiveChange={(item, idx) => {
                  setDeckIndex(idx);
                  setSelectedCardId(item.id);
                  setMapFocusId(item.id);
                }}
                onSelectCard={(item) => {
                  setSelectedCardId(item.id);
                  setMapFocusId(item.id);
                }}
              />
            </div>
          ) : (
            /* Sleek Apartment Cards with Hover/Selection Sync + Score Badge + Humidity Range Chip */
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-1">
              {ranked.map(({ scan, evalResult }) => {
                const score = evalResult.personalMatchScore;
                const dotColor =
                  score >= 72 ? "bg-[#10B981]" : score >= 50 ? "bg-[#F59E0B]" : "bg-[#EF4444]";
                const isHighlighted = activeVisualId === scan.id;
                const humRange = scan.wall.humidityRange;

                return (
                  <Link
                    key={scan.id}
                    href={`/report?id=${scan.id}`}
                    onMouseEnter={() => {
                      setHoveredCardId(scan.id);
                      scheduleMapFocus(scan.id);
                    }}
                    onMouseLeave={() => {
                      setHoveredCardId(null);
                      scheduleMapFocus(null);
                    }}
                    onFocus={() => {
                      setSelectedCardId(scan.id);
                      setMapFocusId(scan.id);
                    }}
                    onClick={() => {
                      setSelectedCardId(scan.id);
                      setMapFocusId(scan.id);
                    }}
                    className={`group flex min-w-0 items-center justify-between gap-3.5 rounded-2xl border bg-white p-4 transition active:scale-[0.99] dark:bg-[#171E28]/90 ${
                      isHighlighted
                        ? "border-[#465568]/65 shadow-[0_12px_30px_rgba(70,85,104,0.14)] ring-1 ring-[#465568]/20 dark:border-white/35 dark:bg-[#1C2532] dark:shadow-[0_12px_32px_rgba(0,0,0,0.45)] dark:ring-white/15"
                        : "border-[#CBD5E1] shadow-[0_6px_20px_rgba(70,85,104,0.06)] hover:border-[#465568]/45 dark:border-white/[0.10] dark:shadow-none dark:hover:border-white/22 dark:hover:bg-[#1C2532]"
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-semibold text-[#2B3645] dark:text-white">
                        {scan.neighborhood}
                      </div>
                      <div className="mt-0.5 truncate text-[11px] text-[#7B8796] dark:text-slate-400">
                        {scan.title}
                      </div>
                      <div className="mt-2 flex flex-wrap items-center gap-1.5">
                        <span className="truncate text-xs text-[#5D6A7B] dark:text-slate-300">
                          {getKeyStrength(scan)}
                        </span>
                        {humRange && (
                          <span className="tabular-nums inline-flex items-center gap-1 rounded-full border border-[#CBD5E1] bg-[#F9FAFC] px-2 py-0.5 text-[10px] font-semibold text-[#465568] dark:border-white/[0.12] dark:bg-white/[0.06] dark:text-slate-200">
                            <Droplets className="h-2.5 w-2.5 text-[#10B981]" strokeWidth={2.2} />
                            <span>
                              {humRange[0]}–{humRange[1]}%
                            </span>
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-2.5">
                      <div className="tabular-nums inline-flex items-center gap-1.5 rounded-full border border-[#E4E7EC] bg-[#F9FAFC] px-2.5 py-1 dark:border-white/[0.12] dark:bg-white/[0.06]">
                        <span className={`h-2 w-2 rounded-full ${dotColor}`} />
                        <span className="text-sm font-bold text-[#465568] dark:text-white">
                          {score}
                        </span>
                      </div>
                      <ArrowUpRight
                        className="h-4 w-4 text-[#7B8796] transition group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-[#465568] dark:text-white/40 dark:group-hover:text-white"
                        strokeWidth={1.75}
                      />
                    </div>
                  </Link>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
