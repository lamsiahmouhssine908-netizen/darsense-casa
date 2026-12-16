"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { MapPin, ArrowUpRight, ShieldCheck, Sparkles, Loader2 } from "lucide-react";
import { computeDeterministicHealthMatch, HEALTH_PROFILES, HealthProfileId, PropertyScan } from "@/lib/types";
import { fetchAllScans, subscribeToLiveScans } from "@/lib/storage";

const CasaMap = dynamic(() => import("@/components/CasaMap"), {
  ssr: false,
  loading: () => (
    <div className="flex h-72 items-center justify-center rounded-2xl border border-zinc-800 bg-zinc-900 font-mono text-xs text-zinc-500">
      Chargement de la carte Casablanca...
    </div>
  ),
});

export default function ExplorePage() {
  const [scans, setScans] = useState<PropertyScan[]>([]);
  const [filterProfile, setFilterProfile] = useState<HealthProfileId>("asthma");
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
      setLivePing(`Nouveau scan reçu en direct : ${newScan.title} (${newScan.neighborhood})`);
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
      if (data.explanation) setAiExplanation(data.explanation); if (data.engine) setAiEngine(data.engine);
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
      evalResult: computeDeterministicHealthMatch(s.solar, s.acoustic, s.wall, s.network, filterProfile),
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
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 border-b border-zinc-800 pb-6 sm:flex-row sm:items-end">
        <div>
          <p className="font-mono text-xs uppercase text-emerald-400">Phase 2 • Data Flywheel Casablanca</p>
          <h1 className="text-2xl font-bold text-white">Carte des Logements Certifiés Santé</h1>
        </div>
        <Link
          href="/scan"
          className="inline-flex shrink-0 items-center justify-center rounded-xl bg-emerald-500 px-4 py-2.5 text-xs font-bold text-zinc-950 hover:bg-emerald-400"
        >
          + Scanner un logement
        </Link>
      </div>

      <form onSubmit={handleAiSearch} className="flex gap-2">
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Demandez en Darija ou FR : Ex. بغيت دار مشمشة ومناسبة للضيقة بعيدة على الصداع..."
          className="w-full rounded-xl border border-zinc-800 bg-zinc-900 px-4 py-3 text-sm text-white placeholder:text-zinc-500 focus:border-emerald-500 focus:outline-none"
        />
        <button
          type="submit"
          disabled={searching}
          className="flex shrink-0 items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-3 text-xs font-bold text-zinc-950 hover:bg-emerald-400 disabled:opacity-50"
        >
          {searching ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
          <span>Match IA</span>
        </button>
      </form>

      {aiExplanation && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-200">
          <strong>Recommandation DarSense IA :</strong> {aiExplanation} {aiEngine && (<span className={`ml-2 inline-flex items-center rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold ${aiEngine === "gemini" ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300" : "border-zinc-700 bg-zinc-800/80 text-zinc-300"}`}>{aiEngine === "gemini" ? "IA Gemini Active" : "Moteur OMS"}</span>)}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <span className="font-mono text-xs text-zinc-500">Profil actif :</span>
        {HEALTH_PROFILES.map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => {
              setFilterProfile(p.id);
              setCustomOrder(null);
              setAiExplanation(null); setAiEngine(null);
            }}
            className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
              filterProfile === p.id
                ? "border-emerald-500 bg-emerald-500/15 text-emerald-300"
                : "border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-zinc-200"
            }`}
          >
            {p.label}
          </button>
        ))}
      </div>

      {livePing && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-4 py-2.5 font-mono text-xs text-emerald-300">
          <span className="h-2 w-2 animate-ping rounded-full bg-emerald-400" />
          <span>{livePing}</span>
        </div>
      )}

      <CasaMap items={ranked} />

      <div className="grid gap-4 sm:grid-cols-2">
        {ranked.map(({ scan, evalResult }) => {
          const score = evalResult.personalMatchScore;
          const badgeStyle =
            score >= 72
              ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-400"
              : score >= 50
              ? "border-amber-500/40 bg-amber-500/10 text-amber-400"
              : "border-red-500/40 bg-red-500/10 text-red-400";

          return (
            <Link
              key={scan.id}
              href={`/report?id=${scan.id}`}
              className="group flex flex-col justify-between rounded-2xl border border-zinc-800 bg-zinc-900/50 p-5 transition hover:border-zinc-600"
            >
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-1.5 font-mono text-[11px] text-zinc-400">
                      <MapPin className="h-3 w-3 text-emerald-400" />
                      <span>{scan.neighborhood}</span>
                    </div>
                    <h2 className="mt-1 font-semibold text-white group-hover:text-emerald-300">{scan.title}</h2>
                  </div>

                  <div className={`shrink-0 rounded-xl border px-3 py-1.5 text-center font-mono ${badgeStyle}`}>
                    <div className="text-lg font-bold leading-none">{score}%</div>
                    <div className="mt-0.5 text-[9px] uppercase">Match</div>
                  </div>
                </div>
                <p className="mt-3 text-xs text-zinc-400">{evalResult.headlineSummary}</p>
              </div>

              <div className="mt-4 flex items-center justify-between border-t border-zinc-800/80 pt-3 font-mono text-[11px] text-zinc-400">
                <div className="flex gap-3">
                  <span>Humidité: {scan.wall.humidityRisk}%</span>
                  <span>Bruit: {scan.acoustic.ambientDb} dB</span>
                  <span>{scan.network.downloadMbps} Mbps</span>
                </div>
                <span className="inline-flex items-center gap-1 text-emerald-400">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </span>
              </div>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
