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

const CasaMap = dynamic(() => import("@/components/CasaMap"), {
  ssr: false,
  loading: () => (
    <div className="flex h-[46vh] min-h-[340px] w-full items-center justify-center bg-[#13161D] text-xs text-white/45 sm:h-[440px]">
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
    <div className="min-h-[100dvh] w-full overflow-x-hidden bg-[#0D0F14] pb-24">
      {/* Full-Bleed Map Section with Floating Frosted Search Pill */}
      <div className="relative w-full">
        <CasaMap items={ranked} highlightedId={customOrder?.[0] ?? null} />

        {/* Subtle bottom fade from map into obsidian canvas */}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 z-[400] h-16 bg-gradient-to-t from-[#0D0F14] to-transparent" />

        {/* Floating Top Bar: Back Button + Frosted AI Search Pill */}
        <div className="absolute inset-x-0 top-4 z-[500] mx-auto flex max-w-2xl items-center gap-2.5 px-4">
          <Link
            href="/"
            aria-label="Retour à l'accueil"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-white/[0.16] bg-[#0D0F14]/75 text-white backdrop-blur-xl transition hover:bg-[#0D0F14]/90 active:scale-95"
          >
            <ArrowLeft className="h-[18px] w-[18px]" strokeWidth={1.75} />
          </Link>

          <form
            onSubmit={handleAiSearch}
            className="flex h-11 flex-1 items-center gap-2 rounded-full border border-white/[0.16] bg-[#0D0F14]/75 pl-4 pr-1.5 backdrop-blur-xl"
          >
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Chercher en Darija ou FR..."
              className="w-full min-w-0 bg-transparent text-xs text-white placeholder:text-white/45 focus:outline-none"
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
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-white/50 hover:text-white"
              >
                <X className="h-3.5 w-3.5" strokeWidth={1.75} />
              </button>
            )}
            <button
              type="submit"
              disabled={searching}
              aria-label="Recherche IA"
              className="flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-white px-3.5 text-xs font-semibold text-[#0D0F14] transition hover:bg-white/90 disabled:opacity-60"
            >
              {searching ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.75} />
              ) : (
                <Sparkles className="h-3.5 w-3.5" strokeWidth={1.75} />
              )}
              <span>IA</span>
            </button>
          </form>
        </div>

        {/* Live Realtime Ping */}
        {livePing && (
          <div className="absolute inset-x-0 bottom-14 z-[500] flex justify-center px-4">
            <div className="inline-flex items-center gap-2 rounded-full border border-white/[0.16] bg-[#0D0F14]/85 px-3.5 py-1.5 text-xs text-white backdrop-blur-xl">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#10B981]" />
              <span>{livePing}</span>
            </div>
          </div>
        )}
      </div>

      {/* Main Content Container */}
      <div className="mx-auto max-w-2xl space-y-5 px-4 pt-4">
        {/* AI Match Explanation (only when active) */}
        {aiExplanation && (
          <div className="rounded-2xl border border-white/[0.12] bg-white/[0.06] px-4 py-3 text-xs leading-relaxed text-white/85 backdrop-blur-xl">
            <div className="mb-1 inline-flex items-center gap-1.5 text-[11px] font-medium text-white/60">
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
                  ? "bg-white font-semibold text-[#0D0F14]"
                  : "border border-white/[0.10] bg-white/[0.05] text-white/65 hover:text-white"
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
              score >= 72 ? "bg-[#10B981]" : score >= 50 ? "bg-amber-400" : "bg-red-400";

            return (
              <Link
                key={scan.id}
                href={`/report?id=${scan.id}`}
                className="group flex items-center justify-between gap-4 rounded-2xl border border-white/[0.10] bg-white/[0.05] p-4 backdrop-blur-xl transition hover:border-white/20 hover:bg-white/[0.08] active:scale-[0.99]"
              >
                <div className="min-w-0">
                  <div className="truncate text-sm font-semibold text-white">
                    {scan.neighborhood}
                  </div>
                  <div className="mt-1 truncate text-xs text-white/55">{getKeyStrength(scan)}</div>
                </div>

                <div className="flex shrink-0 items-center gap-3">
                  <div className="flex items-center gap-1.5">
                    <span className={`h-2 w-2 rounded-full ${dotColor}`} />
                    <span className="text-base font-bold text-white">{score}</span>
                  </div>
                  <ArrowUpRight
                    className="h-4 w-4 text-white/40 transition group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-white"
                    strokeWidth={1.75}
                  />
                </div>
              </Link>
            );
          })}
        </div>
      </div>

      {/* Bottom Floating White Pill CTA */}
      <div className="fixed inset-x-0 bottom-5 z-[500] flex justify-center px-4">
        <Link
          href="/scan"
          className="flex h-12 items-center justify-center rounded-full bg-white px-7 text-sm font-semibold text-[#0D0F14] shadow-[0_12px_40px_rgba(0,0,0,0.6)] transition hover:bg-white/90 active:scale-95"
        >
          Scanner un logement
        </Link>
      </div>
    </div>
  );
}
