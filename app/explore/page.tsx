"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { ArrowLeft, ArrowUpRight, Sparkles, Loader2, X } from "lucide-react";
import {
  computeDeterministicHealthMatch,
  HEALTH_PROFILES,
  HealthProfileId,
  PropertyScan,
} from "@/lib/types";
import { fetchAllScans, subscribeToLiveScans } from "@/lib/storage";
import HomeInspectorLogo from "@/components/HomeInspectorLogo";
import ThemeToggle from "@/components/ThemeToggle";

const CasaMap = dynamic(() => import("@/components/CasaMap"), {
  ssr: false,
  loading: () => (
    <div className="flex h-[46vh] min-h-[340px] w-full items-center justify-center bg-[#E4E7EC] text-xs text-[#5D6A7B] dark:bg-[#171E28] dark:text-white/45 sm:h-[440px]">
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
    { score: scan.acoustic.acousticScore, label: `Calme · ${scan.acoustic.ambientDb} dB` },
    { score: scan.wall.wallScore, label: wallLabel },
    { score: scan.network.networkScore, label: `Réseau · ${Math.round(scan.network.downloadMbps)} Mbps` },
  ];
  candidates.sort((a, b) => b.score - a.score);
  return candidates[0].label;
}

export default function ExplorePage() {
  const [scans, setScans] = useState<PropertyScan[]>([]);
  const [filterProfile, setFilterProfile] = useState<HealthProfileId>("standard");
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [aiExplanation, setAiExplanation] = useState<string | null>(null);
  const [customOrder, setCustomOrder] = useState<string[] | null>(null);
  const [aiEngine, setAiEngine] = useState<"gemini" | "oms-fallback" | null>(null);
  const [livePing, setLivePing] = useState<string | null>(null);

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
    };
  }, []);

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
      }
    } finally {
      setSearching(false);
    }
  };

  const ranked = scans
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
    });

  return (
    <div className="min-h-[100dvh] w-full overflow-x-hidden bg-[#F4F4F4] pb-24 text-[#2B3645] transition-colors dark:bg-[#0F141B] dark:text-white">
      {/* Full-Bleed Map Section with Floating Frosted Search Pill & Theme Toggle */}
      <div className="relative w-full">
        <CasaMap items={ranked} highlightedId={customOrder?.[0] ?? null} />

        {/* Subtle bottom fade from map into theme canvas */}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 z-[400] h-16 bg-gradient-to-t from-[#F4F4F4] to-transparent dark:from-[#0F141B]" />

        {/* Floating Top Bar: Back Button + Frosted AI Search Pill + Theme Toggle */}
        <div className="absolute inset-x-0 top-4 z-[500] mx-auto flex max-w-2xl items-center gap-2 px-4">
          <Link
            href="/"
            aria-label="Retour à l'accueil"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-[#CBD5E1] bg-white/88 text-[#465568] shadow-[0_8px_24px_rgba(43,54,69,0.14)] backdrop-blur-xl transition hover:bg-white active:scale-95 dark:border-white/[0.16] dark:bg-[#0F141B]/78 dark:text-white dark:shadow-none dark:hover:bg-[#0F141B]/92"
          >
            <ArrowLeft className="h-[18px] w-[18px]" strokeWidth={1.75} />
          </Link>

          <form
            onSubmit={handleAiSearch}
            className="flex h-11 flex-1 items-center gap-2 rounded-full border border-[#CBD5E1] bg-white/88 pl-4 pr-1.5 shadow-[0_8px_24px_rgba(43,54,69,0.14)] backdrop-blur-xl dark:border-white/[0.16] dark:bg-[#0F141B]/78 dark:shadow-none"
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

          <ThemeToggle />
        </div>

        {/* Live Realtime Ping */}
        {livePing && (
          <div className="absolute inset-x-0 bottom-14 z-[500] flex justify-center px-4">
            <div className="inline-flex items-center gap-2 rounded-full border border-[#CBD5E1] bg-white/92 px-3.5 py-1.5 text-xs font-medium text-[#2B3645] shadow-lg backdrop-blur-xl dark:border-white/[0.16] dark:bg-[#0F141B]/88 dark:text-white">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#10B981]" />
              <span>{livePing}</span>
            </div>
          </div>
        )}
      </div>

      {/* Main Content Container */}
      <div className="mx-auto max-w-2xl space-y-4 px-4 pt-3">
        {/* Official HomeInspector Header Strip */}
        <div className="flex items-center justify-between gap-3">
          <HomeInspectorLogo variant="lockup" className="h-5 w-auto max-w-[185px]" />
          <span className="rounded-full border border-[#CBD5E1] bg-white px-2.5 py-0.5 text-[11px] font-medium text-[#5D6A7B] dark:border-white/[0.12] dark:bg-[#171E28] dark:text-slate-300">
            {ranked.length} {ranked.length > 1 ? "logements" : "logement"}
          </span>
        </div>

        {/* AI Match Explanation (only when active) */}
        {aiExplanation && (
          <div className="rounded-2xl border border-[#CBD5E1] bg-white px-4 py-3 text-xs leading-relaxed text-[#2B3645] shadow-[0_8px_24px_rgba(70,85,104,0.06)] backdrop-blur-xl dark:border-white/[0.12] dark:bg-[#171E28]/85 dark:text-slate-200 dark:shadow-none">
            <div className="mb-1 inline-flex items-center gap-1.5 text-[11px] font-medium text-[#5D6A7B] dark:text-slate-400">
              {aiEngine === "gemini" && <span className="h-1.5 w-1.5 rounded-full bg-[#10B981]" />}
              <span>{aiEngine === "gemini" ? "IA Gemini Active" : "Moteur OMS"}</span>
            </div>
            <p>{aiExplanation}</p>
          </div>
        )}

        {/* Minimal Profile Filter Pills */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          {HEALTH_PROFILES.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => {
                setFilterProfile(p.id);
                setCustomOrder(null);
                setAiExplanation(null);
                setAiEngine(null);
              }}
              className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-medium transition ${
                filterProfile === p.id
                  ? "bg-[#465568] font-semibold text-white shadow-sm dark:bg-white dark:text-[#0F141B]"
                  : "border border-[#CBD5E1] bg-white text-[#5D6A7B] hover:border-[#465568]/45 hover:text-[#2B3645] dark:border-white/[0.12] dark:bg-[#171E28] dark:text-slate-300 dark:hover:text-white"
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        {/* Minimal Apartment Cards */}
        <div className="grid gap-3 sm:grid-cols-2">
          {ranked.map(({ scan, evalResult }) => {
            const score = evalResult.personalMatchScore;
            const dotColor =
              score >= 72 ? "bg-[#10B981]" : score >= 50 ? "bg-[#F59E0B]" : "bg-[#EF4444]";

            return (
              <Link
                key={scan.id}
                href={`/report?id=${scan.id}`}
                className="group flex items-center justify-between gap-4 rounded-2xl border border-[#CBD5E1] bg-white p-4 shadow-[0_6px_20px_rgba(70,85,104,0.06)] transition hover:border-[#465568]/45 active:scale-[0.99] dark:border-white/[0.10] dark:bg-[#171E28]/85 dark:shadow-none dark:hover:border-white/22 dark:hover:bg-[#1C2532]"
              >
                <div className="min-w-0">
                  <div className="truncate text-sm font-semibold text-[#2B3645] dark:text-white">
                    {scan.neighborhood}
                  </div>
                  <div className="mt-1 truncate text-xs text-[#5D6A7B] dark:text-slate-400">
                    {getKeyStrength(scan)}
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-3">
                  <div className="flex items-center gap-1.5">
                    <span className={`h-2 w-2 rounded-full ${dotColor}`} />
                    <span className="text-base font-bold text-[#465568] dark:text-white">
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
      </div>

      {/* Bottom Floating Primary Pill CTA */}
      <div className="fixed inset-x-0 bottom-5 z-[500] flex justify-center px-4">
        <Link
          href="/scan"
          className="flex h-12 items-center justify-center rounded-full bg-[#465568] px-7 text-sm font-semibold text-white shadow-[0_12px_36px_rgba(70,85,104,0.35)] transition hover:bg-[#374454] active:scale-95 dark:bg-white dark:text-[#0F141B] dark:shadow-[0_12px_40px_rgba(0,0,0,0.6)] dark:hover:bg-white/90"
        >
          Scanner un logement
        </Link>
      </div>
    </div>
  );
}
