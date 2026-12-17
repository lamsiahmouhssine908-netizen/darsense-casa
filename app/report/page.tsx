"use client";

import { Suspense, useEffect, useState } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import Link from "next/link";
import {
  ArrowLeft,
  Printer,
  RefreshCw,
  ChevronDown,
  ChevronUp,
  MapPin,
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

function getVerdictLabel(score: number): "Recommandé" | "Sous conditions" | "Déconseillé" {
  if (score >= 72) return "Recommandé";
  if (score >= 50) return "Sous conditions";
  return "Déconseillé";
}

function ReportContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const id = searchParams.get("id");
  const [scan, setScan] = useState<PropertyScan | null>(null);
  const [activeProfile, setActiveProfile] = useState<HealthProfileId>("standard");
  const [match, setMatch] = useState<HealthMatchResult | null>(null);
  const [recomputing, setRecomputing] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);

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

  const score = displayedMatch.personalMatchScore;
  const scoreDelta = score - match.personalMatchScore;
  const verdictLabel = getVerdictLabel(score);
  const isGemini = displayedMatch.engine === "gemini" || displayedMatch.usedAI;

  const verdictDot =
    score >= 72 ? "bg-[#10B981]" : score >= 50 ? "bg-amber-400" : "bg-red-400";

  return (
    <div className="relative min-h-[100dvh] w-full overflow-x-hidden bg-[#0D0F14] sm:flex sm:items-start sm:justify-center sm:px-6 sm:py-10">
      <div className="relative mx-auto flex min-h-[100dvh] w-full flex-col bg-[#0D0F14] sm:min-h-[800px] sm:max-w-[440px] sm:rounded-[38px] sm:border sm:border-white/[0.12] sm:bg-[#13161D]/70 sm:shadow-[0_30px_100px_rgba(0,0,0,0.75)]">
        {/* Top Floating Bar */}
        <header className="flex items-center justify-between px-5 pt-5 print:hidden">
          <button
            type="button"
            onClick={() => router.push("/explore")}
            aria-label="Retour à la carte"
            className="flex h-11 w-11 items-center justify-center rounded-full border border-white/[0.14] bg-white/[0.08] text-white backdrop-blur-xl transition hover:bg-white/[0.14] active:scale-95"
          >
            <ArrowLeft className="h-[18px] w-[18px]" strokeWidth={1.75} />
          </button>

          <span className="text-xs font-medium tracking-wide text-white/55">Certificat Santé</span>

          <button
            type="button"
            onClick={() => window.print()}
            aria-label="Imprimer ou exporter en PDF"
            className="flex h-11 w-11 items-center justify-center rounded-full border border-white/[0.14] bg-white/[0.08] text-white backdrop-blur-xl transition hover:bg-white/[0.14] active:scale-95"
          >
            <Printer className="h-[18px] w-[18px]" strokeWidth={1.75} />
          </button>
        </header>

        {/* Editorial Certificate Content */}
        <div className="flex flex-1 flex-col gap-6 px-5 pb-8 pt-6">
          {/* 1. Airy Score Header */}
          <div className="flex flex-col items-center text-center">
            <div className="text-[64px] font-bold leading-none tracking-[-0.04em] text-white">
              {score}
              <span className="text-2xl font-medium text-white/40">/100</span>
            </div>

            {scoreDelta > 0 && (
              <span className="mt-1.5 text-xs font-semibold text-[#10B981]">
                +{scoreDelta} pts après travaux
              </span>
            )}

            <h1 className="mt-3 text-lg font-semibold leading-snug text-white">{scan.title}</h1>

            <div className="mt-1 inline-flex items-center gap-1.5 text-xs text-white/55">
              <MapPin className="h-3.5 w-3.5" strokeWidth={1.75} />
              <span>{scan.neighborhood}</span>
            </div>

            {/* Single Verdict Pill + Subtle Engine Indicator */}
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
              <span className="inline-flex items-center gap-2 rounded-full border border-white/[0.14] bg-white/[0.08] px-3.5 py-1.5 text-xs font-semibold text-white backdrop-blur-xl">
                <span className={`h-2 w-2 rounded-full ${verdictDot}`} />
                <span>{verdictLabel}</span>
              </span>

              <span className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.10] bg-white/[0.04] px-3 py-1.5 text-[11px] text-white/65">
                {isGemini && <span className="h-1.5 w-1.5 rounded-full bg-[#10B981]" />}
                <span>{isGemini ? "IA Gemini Active" : "Moteur OMS"}</span>
              </span>
            </div>
          </div>

          {/* 2. Clean 4-Metric Strip (Borderless) */}
          <div className="grid grid-cols-4 pt-1 text-center">
            <div>
              <div className="text-xl font-semibold text-white">{scan.solar.solarScore}</div>
              <div className="mt-0.5 text-[11px] text-white/45">Soleil</div>
            </div>
            <div>
              <div className="text-xl font-semibold text-white">{effAcoustic.ambientDb} dB</div>
              <div className="mt-0.5 text-[11px] text-white/45">Son</div>
            </div>
            <div>
              <div className="text-xl font-semibold text-white">{effWall.wallScore}</div>
              <div className="mt-0.5 text-[11px] text-white/45">Murs 360°</div>
            </div>
            <div>
              <div className="text-xl font-semibold text-white">
                {Math.round(scan.network.downloadMbps)}
              </div>
              <div className="mt-0.5 text-[11px] text-white/45">Mbps</div>
            </div>
          </div>

          {/* 3. Focused Gemini Verdict & Negotiation Card */}
          <div className="print-card space-y-4 rounded-2xl border border-white/[0.10] bg-white/[0.06] p-5 backdrop-blur-xl">
            <div>
              <div className="text-[11px] font-medium uppercase tracking-wider text-white/45">
                Synthèse OMS
              </div>
              <p className="mt-1.5 text-sm leading-relaxed text-white/90">
                {displayedMatch.headlineSummary}
              </p>
            </div>

            <div className="border-t border-white/[0.08] pt-4">
              <div className="text-[11px] font-medium uppercase tracking-wider text-white/45">
                Négociation loyer (MAD)
              </div>
              <p className="mt-1.5 text-sm leading-relaxed text-white/80">
                {displayedMatch.negotiationTip}
              </p>
            </div>
          </div>

          {/* 4. Collapsible Technical Details, Radar, Simulation & Amenities */}
          <div className="rounded-2xl border border-white/[0.10] bg-white/[0.04] backdrop-blur-xl">
            <button
              type="button"
              onClick={() => setDetailsOpen((v) => !v)}
              className="flex w-full items-center justify-between px-4 py-3.5 text-left text-xs font-semibold text-white/85"
            >
              <span>Détails, Radar &amp; Simulation</span>
              {detailsOpen ? (
                <ChevronUp className="h-4 w-4 text-white/50" strokeWidth={1.75} />
              ) : (
                <ChevronDown className="h-4 w-4 text-white/50" strokeWidth={1.75} />
              )}
            </button>

            {detailsOpen && (
              <div className="space-y-5 border-t border-white/[0.08] p-4">
                {/* Live Profile Switcher */}
                <div className="print:hidden">
                  <div className="mb-2 flex items-center justify-between text-[11px] text-white/50">
                    <span>Profil santé</span>
                    {recomputing && <RefreshCw className="h-3.5 w-3.5 animate-spin text-white/70" />}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {HEALTH_PROFILES.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => handleSwitchProfile(p.id)}
                        disabled={recomputing}
                        className={`rounded-full px-3 py-1.5 text-xs font-medium transition ${
                          activeProfile === p.id
                            ? "bg-white font-semibold text-[#0D0F14]"
                            : "border border-white/[0.10] bg-white/[0.05] text-white/70 hover:text-white"
                        }`}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* What-If Simulator */}
                <div className="print:hidden">
                  <div className="mb-2 text-[11px] text-white/50">Simuler des travaux</div>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => setSimAntiMold((v) => !v)}
                      className={`rounded-full px-3 py-1.5 text-xs font-medium transition ${
                        simAntiMold
                          ? "bg-white font-semibold text-[#0D0F14]"
                          : "border border-white/[0.10] bg-white/[0.05] text-white/70 hover:text-white"
                      }`}
                    >
                      {simAntiMold ? "✓ " : "+ "}Anti-humidité
                    </button>
                    <button
                      type="button"
                      onClick={() => setSimDoubleGlazing((v) => !v)}
                      className={`rounded-full px-3 py-1.5 text-xs font-medium transition ${
                        simDoubleGlazing
                          ? "bg-white font-semibold text-[#0D0F14]"
                          : "border border-white/[0.10] bg-white/[0.05] text-white/70 hover:text-white"
                      }`}
                    >
                      {simDoubleGlazing ? "✓ " : "+ "}Double vitrage
                    </button>
                  </div>
                </div>

                {/* Radar Chart */}
                <ScoreRadar
                  solar={scan.solar.solarScore}
                  acoustic={effAcoustic.acousticScore}
                  wall={effWall.wallScore}
                  network={scan.network.networkScore}
                />

                {/* Condition Breakdown */}
                <div className="space-y-2">
                  <div className="text-[11px] text-white/50">Alertes OMS</div>
                  {displayedMatch.conditionAlerts.map((alert) => {
                    const dot =
                      alert.status === "safe"
                        ? "bg-[#10B981]"
                        : alert.status === "warning"
                        ? "bg-amber-400"
                        : "bg-red-400";
                    return (
                      <div
                        key={alert.condition}
                        className="rounded-xl border border-white/[0.08] bg-white/[0.03] px-3.5 py-2.5"
                      >
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-white">{alert.condition}</span>
                          <span className="inline-flex items-center gap-1.5 text-[11px] text-white/65">
                            <span className={`h-1.5 w-1.5 rounded-full ${dot}`} />
                            {alert.badgeText}
                          </span>
                        </div>
                        <p className="mt-1 text-xs leading-relaxed text-white/55">{alert.reason}</p>
                      </div>
                    );
                  })}
                </div>

                {/* Nearby Amenities */}
                {scan.amenities.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-[11px] text-white/50">À proximité (OpenStreetMap)</div>
                    <div className="divide-y divide-white/[0.06] rounded-xl border border-white/[0.08] bg-white/[0.03]">
                      {scan.amenities.map((a, idx) => (
                        <div
                          key={idx}
                          className="flex items-center justify-between px-3.5 py-2 text-xs"
                        >
                          <span className="truncate text-white/80">{a.name}</span>
                          <span className="shrink-0 pl-2 text-white/45">{a.distanceM} m</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* 5. QR Certificate */}
          <CertificateQR
            scanId={scan.id}
            title={scan.title}
            neighborhood={scan.neighborhood}
            score={score}
            verdict={verdictLabel}
          />

          {/* 6. Bottom Primary / Secondary Actions */}
          <div className="flex flex-col gap-2.5 print:hidden">
            <Link
              href="/scan"
              className="flex h-[52px] w-full items-center justify-center rounded-full bg-white px-6 text-[15px] font-semibold text-[#0D0F14] transition hover:bg-white/90 active:scale-[0.99]"
            >
              Nouveau scan
            </Link>
            <Link
              href="/explore"
              className="flex h-12 w-full items-center justify-center rounded-full border border-white/[0.14] bg-white/[0.08] px-5 text-xs font-semibold text-white backdrop-blur-xl transition hover:bg-white/[0.14]"
            >
              Explorer Casablanca
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function ReportPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-[100dvh] items-center justify-center bg-[#0D0F14] text-xs text-white/50">
          Chargement du certificat...
        </div>
      }
    >
      <ReportContent />
    </Suspense>
  );
}
