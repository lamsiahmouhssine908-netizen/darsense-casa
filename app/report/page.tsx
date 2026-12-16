"use client";

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import {
  AlertTriangle,
  CheckCircle2,
  XCircle,
  MapPin,
  Printer,
  RefreshCw,
  Shield,
  HandCoins,
  Wrench,
} from "lucide-react";
import {
  computeDeterministicHealthMatch,
  HEALTH_PROFILES,
  HealthMatchResult,
  HealthProfileId,
  PropertyScan,
  SEEDED_CASA_SCANS,
} from "@/lib/types";
import { fetchScanById, saveScanAsync } from "@/lib/storage";
import ScoreRadar from "@/components/ScoreRadar";
import CertificateQR from "@/components/CertificateQR";

function ReportContent() {
  const searchParams = useSearchParams();
  const id = searchParams.get("id");
  const [scan, setScan] = useState<PropertyScan | null>(null);
  const [activeProfile, setActiveProfile] = useState<HealthProfileId>("standard");
  const [match, setMatch] = useState<HealthMatchResult | null>(null);
  const [recomputing, setRecomputing] = useState(false);

  const [simAntiMold, setSimAntiMold] = useState(false);
  const [simDoubleGlazing, setSimDoubleGlazing] = useState(false);

  useEffect(() => {
    let mounted = true;
    (async () => {
      const found = (id ? await fetchScanById(id) : undefined) || SEEDED_CASA_SCANS[0];
      if (!mounted) return;
      setScan(found);
      setActiveProfile(found.profile);
      setMatch(found.healthMatch);
    })();
    return () => {
      mounted = false;
    };
  }, [id]);

  const handleSwitchProfile = async (newProfile: HealthProfileId) => {
    if (!scan || newProfile === activeProfile) return;
    setActiveProfile(newProfile);
    setSimAntiMold(false);
    setSimDoubleGlazing(false);
    setRecomputing(true);
    try {
      const res = await fetch("/api/health-match", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          solar: scan.solar,
          acoustic: scan.acoustic,
          wall: scan.wall,
          network: scan.network,
          amenities: scan.amenities,
          profile: newProfile,
          customNote: scan.customNote,
        }),
      });
      const updatedMatch: HealthMatchResult = await res.json();
      setMatch(updatedMatch);
      const updatedScan = { ...scan, profile: newProfile, healthMatch: updatedMatch };
      setScan(updatedScan);
      await saveScanAsync(updatedScan);
    } finally {
      setRecomputing(false);
    }
  };

  if (!scan || !match) return null;

  const effWall = simAntiMold
    ? {
        ...scan.wall,
        humidityRisk: Math.max(25, scan.wall.humidityRisk - 38),
        moldDetected: false,
        wallScore: Math.min(92, scan.wall.wallScore + 42),
      }
    : scan.wall;

  const effAcoustic = simDoubleGlazing
    ? {
        ...scan.acoustic,
        ambientDb: Math.max(36, scan.acoustic.ambientDb - 14),
        isolationGrade: "Excellente" as const,
        acousticScore: Math.min(92, scan.acoustic.acousticScore + 32),
      }
    : scan.acoustic;

  const displayedMatch =
    simAntiMold || simDoubleGlazing
      ? computeDeterministicHealthMatch(scan.solar, effAcoustic, effWall, scan.network, activeProfile)
      : match;

  const scoreDelta = displayedMatch.personalMatchScore - match.personalMatchScore;

  const scoreColor =
    displayedMatch.personalMatchScore >= 72
      ? "text-emerald-400 border-emerald-500/40 bg-emerald-500/10"
      : displayedMatch.personalMatchScore >= 50
      ? "text-amber-400 border-amber-500/40 bg-amber-500/10"
      : "text-red-400 border-red-500/40 bg-red-500/10";

  return (
    <div className="space-y-6">
      <div className="print-card flex flex-col justify-between gap-4 rounded-2xl border border-zinc-800 bg-zinc-900/70 p-6 sm:flex-row sm:items-center">
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-wider text-emerald-400">
            <Shield className="h-3.5 w-3.5" />
            <span>Certificat DarSense</span><span className={`ml-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold tracking-normal ${displayedMatch.engine === "gemini" || displayedMatch.usedAI ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300" : "border-zinc-700 bg-zinc-800/80 text-zinc-300"}`}>{displayedMatch.engine === "gemini" || displayedMatch.usedAI ? "IA Gemini Active" : "Moteur OMS"}</span>
          </div>
          <h1 className="text-2xl font-bold text-white">{scan.title}</h1>
          <div className="flex items-center gap-2 text-xs text-zinc-400">
            <MapPin className="h-3.5 w-3.5 text-zinc-500" />
            <span>{scan.neighborhood}</span>
            <span>•</span>
            <span className="font-mono">
              {scan.lat.toFixed(4)}, {scan.lng.toFixed(4)}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-4">
          <div className="text-right">
            <div className="font-mono text-[11px] uppercase text-zinc-500">Compatibilité Santé</div>
            <div className="text-xs font-semibold text-zinc-200">{displayedMatch.verdict}</div>
            {scoreDelta > 0 && (
              <div className="font-mono text-[11px] font-bold text-emerald-400">+{scoreDelta}% après travaux</div>
            )}
          </div>
          <div className={`flex h-20 w-20 flex-col items-center justify-center rounded-2xl border font-mono ${scoreColor}`}>
            <span className="text-3xl font-bold">{displayedMatch.personalMatchScore}%</span>
            <span className="text-[10px] opacity-80">MATCH</span>
          </div>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 print:hidden">
        <div className="rounded-2xl border border-zinc-800 bg-zinc-900/40 p-4">
          <div className="mb-2.5 flex items-center justify-between">
            <span className="font-mono text-xs text-zinc-300">Profil Santé (Recalcul Live) :</span>
            {recomputing && <RefreshCw className="h-3.5 w-3.5 animate-spin text-emerald-400" />}
          </div>
          <div className="flex flex-wrap gap-2">
            {HEALTH_PROFILES.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => handleSwitchProfile(p.id)}
                disabled={recomputing}
                className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                  activeProfile === p.id
                    ? "border-emerald-500 bg-emerald-500 font-bold text-zinc-950"
                    : "border-zinc-800 bg-zinc-950 text-zinc-300 hover:border-zinc-600"
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        <div className="rounded-2xl border border-zinc-800 bg-zinc-900/40 p-4">
          <div className="mb-2.5 flex items-center gap-1.5 font-mono text-xs text-emerald-400">
            <Wrench className="h-3.5 w-3.5" />
            <span>Simulateur d&apos;Intervention (What-If) :</span>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setSimAntiMold((v) => !v)}
              className={`rounded-lg border px-3 py-1.5 text-xs transition ${
                simAntiMold
                  ? "border-emerald-500 bg-emerald-500/20 text-emerald-300"
                  : "border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-zinc-200"
              }`}
            >
              {simAntiMold ? "✓ " : "+ "}Traitement Anti-Humidité / VMC
            </button>
            <button
              type="button"
              onClick={() => setSimDoubleGlazing((v) => !v)}
              className={`rounded-lg border px-3 py-1.5 text-xs transition ${
                simDoubleGlazing
                  ? "border-emerald-500 bg-emerald-500/20 text-emerald-300"
                  : "border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-zinc-200"
              }`}
            >
              {simDoubleGlazing ? "✓ " : "+ "}Double Vitrage Phonique
            </button>
          </div>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <ScoreRadar
          solar={scan.solar.solarScore}
          acoustic={effAcoustic.acousticScore}
          wall={effWall.wallScore}
          network={scan.network.networkScore}
        />

        <div className="flex flex-col justify-between gap-4 sm:col-span-2">
          <div className="print-card rounded-2xl border border-zinc-800 bg-zinc-900/50 p-5">
            <div className="font-mono text-[11px] uppercase text-zinc-500">Diagnostic Environnemental IA</div>
            <p className="mt-2 text-sm leading-relaxed text-zinc-100">{displayedMatch.headlineSummary}</p>
            <p className="mt-2 text-xs text-zinc-400">Murs scannés : {effWall.visualSummary}</p>
          </div>

          <div className="print-card rounded-2xl border border-emerald-500/20 bg-emerald-500/5 p-5">
            <div className="flex items-center gap-1.5 font-mono text-[11px] uppercase text-emerald-400">
              <HandCoins className="h-3.5 w-3.5" />
              <span>Levier de négociation Casablanca</span>
            </div>
            <p className="mt-1.5 text-sm leading-relaxed text-zinc-200">{displayedMatch.negotiationTip}</p>
          </div>
        </div>
      </div>

      <section className="space-y-3">
        <h2 className="font-mono text-xs uppercase tracking-wider text-zinc-400">
          Compatibilité par pathologie (Référentiel OMS)
        </h2>
        <div className="grid gap-3 sm:grid-cols-2">
          {displayedMatch.conditionAlerts.map((alert) => {
            const Icon = alert.status === "safe" ? CheckCircle2 : alert.status === "warning" ? AlertTriangle : XCircle;
            const style =
              alert.status === "safe"
                ? "border-emerald-500/30 bg-emerald-500/5 text-emerald-400"
                : alert.status === "warning"
                ? "border-amber-500/30 bg-amber-500/5 text-amber-400"
                : "border-red-500/30 bg-red-500/5 text-red-400";

            return (
              <div key={alert.condition} className={`print-card rounded-xl border p-4 ${style}`}>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-white">{alert.condition}</span>
                  <span className="inline-flex items-center gap-1 rounded-full border border-current/30 px-2 py-0.5 font-mono text-[10px]">
                    <Icon className="h-3 w-3" />
                    {alert.badgeText}
                  </span>
                </div>
                <p className="mt-2 text-xs leading-relaxed text-zinc-300">{alert.reason}</p>
              </div>
            );
          })}
        </div>
      </section>

      <section className="print-card rounded-2xl border border-zinc-800 bg-zinc-900/40 p-5">
        <h2 className="mb-3 font-mono text-xs uppercase tracking-wider text-zinc-400">
          Commodités à proximité (OpenStreetMap Live)
        </h2>
        <div className="grid gap-2 sm:grid-cols-2">
          {scan.amenities.map((a, idx) => (
            <div
              key={idx}
              className="flex items-center justify-between rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs"
            >
              <span className="font-medium text-zinc-200">{a.name}</span>
              <span className="font-mono text-emerald-400">{a.distanceM} m</span>
            </div>
          ))}
        </div>
      </section>

      <CertificateQR
        scanId={scan.id}
        title={scan.title}
        neighborhood={scan.neighborhood}
        score={displayedMatch.personalMatchScore}
        verdict={displayedMatch.verdict}
      />

      <div className="flex flex-wrap gap-3 print:hidden">
        <button
          type="button"
          onClick={() => window.print()}
          className="flex items-center gap-2 rounded-xl bg-white px-5 py-3 text-xs font-bold text-zinc-950 hover:bg-zinc-200"
        >
          <Printer className="h-4 w-4" />
          <span>Exporter Certificat PDF</span>
        </button>
        <Link
          href="/explore"
          className="rounded-xl border border-zinc-800 bg-zinc-900 px-5 py-3 text-xs font-semibold text-zinc-200 hover:border-zinc-600"
        >
          Explorer la carte Casablanca →
        </Link>
      </div>
    </div>
  );
}

export default function ReportPage() {
  return (
    <Suspense fallback={<div className="py-20 text-center font-mono text-xs text-zinc-500">Chargement...</div>}>
      <ReportContent />
    </Suspense>
  );
}
