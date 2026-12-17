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
  ShieldCheck,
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
import NearbyArcCarousel from "@/components/NearbyArcCarousel";
import HomeInspectorLogo from "@/components/HomeInspectorLogo";
import ThemeToggle from "@/components/ThemeToggle";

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
  const isVerified = score >= 72;

  const activeProfileMeta = HEALTH_PROFILES.find((p) => p.id === activeProfile);

  const verdictDot =
    score >= 72 ? "bg-[#10B981]" : score >= 50 ? "bg-[#F59E0B]" : "bg-[#EF4444]";
  const ringStroke =
    score >= 72 ? "#10B981" : score >= 50 ? "#F59E0B" : "#EF4444";

  const gaugeRadius = 56;
  const gaugeCirc = 2 * Math.PI * gaugeRadius;
  const gaugeOffset = gaugeCirc * (1 - Math.max(0, Math.min(100, score)) / 100);

  return (
    <div className="relative min-h-[100dvh] w-full overflow-x-hidden bg-[#F4F4F4] text-[#2B3645] transition-colors dark:bg-[#0F141B] dark:text-white sm:flex sm:items-start sm:justify-center sm:px-6 sm:py-10">
      <div className="relative mx-auto flex min-h-[100dvh] w-full flex-col bg-[#F4F4F4] dark:bg-[#0F141B] sm:min-h-[800px] sm:max-w-[440px] sm:rounded-[38px] sm:border sm:border-[#CBD5E1] sm:bg-[#F9FAFC] sm:shadow-[0_28px_80px_rgba(43,54,69,0.14)] dark:sm:border-white/[0.12] dark:sm:bg-[#141B24]/95 dark:sm:shadow-[0_30px_100px_rgba(0,0,0,0.75)]">
        {/* Top Floating Bar with HomeInspector Lockup + Theme Toggle */}
        <header className="flex items-center justify-between gap-2 px-5 pt-5 print:hidden">
          <button
            type="button"
            onClick={() => router.push("/explore")}
            aria-label="Retour à la carte"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-[#CBD5E1] bg-white/90 text-[#465568] shadow-[0_4px_14px_rgba(70,85,104,0.08)] backdrop-blur-xl transition hover:bg-white active:scale-95 dark:border-white/[0.14] dark:bg-white/[0.08] dark:text-white dark:shadow-none dark:hover:bg-white/[0.14]"
          >
            <ArrowLeft className="h-[18px] w-[18px]" strokeWidth={1.75} />
          </button>

          <HomeInspectorLogo variant="lockup" className="h-4 w-auto max-w-[175px] sm:h-5" />

          <div className="flex items-center gap-2">
            <ThemeToggle size="sm" />
            <button
              type="button"
              onClick={() => window.print()}
              aria-label="Imprimer ou exporter en PDF"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[#CBD5E1] bg-white/90 text-[#465568] shadow-[0_4px_14px_rgba(70,85,104,0.08)] backdrop-blur-xl transition hover:bg-white active:scale-95 dark:border-white/[0.14] dark:bg-white/[0.08] dark:text-white dark:shadow-none dark:hover:bg-white/[0.14]"
            >
              <Printer className="h-4 w-4" strokeWidth={1.75} />
            </button>
          </div>
        </header>

        {/* Editorial Certificate Content */}
        <div className="flex flex-1 flex-col gap-5 px-5 pb-8 pt-5">
          {/* 1. Signature HomeInspector "Diagnostic Home Score" Certificate Card */}
          <div className="print-card relative overflow-hidden rounded-[28px] bg-[#465568] p-6 text-center text-white shadow-[0_20px_50px_rgba(70,85,104,0.28)] dark:border dark:border-white/[0.14] dark:bg-gradient-to-b dark:from-[#2B394B] dark:to-[#1B2431] dark:shadow-[0_22px_54px_rgba(0,0,0,0.55)]">
            <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-[0.14em] text-white/70">
              <span>Diagnostic Home Score · HomeInspector</span>
              <HomeInspectorLogo variant="mark" tone="light" className="h-3.5 w-auto opacity-85" />
            </div>

            {/* Circular Score Ring */}
            <div className="relative mx-auto mt-4 flex h-[136px] w-[136px] items-center justify-center">
              <svg className="h-[136px] w-[136px] -rotate-90" viewBox="0 0 136 136">
                <circle
                  cx="68"
                  cy="68"
                  r={gaugeRadius}
                  fill="none"
                  stroke="rgba(255,255,255,0.16)"
                  strokeWidth="9"
                />
                <circle
                  cx="68"
                  cy="68"
                  r={gaugeRadius}
                  fill="none"
                  stroke={ringStroke}
                  strokeWidth="9"
                  strokeLinecap="round"
                  strokeDasharray={gaugeCirc}
                  strokeDashoffset={gaugeOffset}
                  className="transition-all duration-500"
                />
              </svg>
              <div className="absolute flex flex-col items-center">
                <div className="text-[42px] font-bold leading-none tracking-[-0.04em] text-white">
                  {score}
                  <span className="text-base font-medium text-white/55">/100</span>
                </div>
                {scoreDelta > 0 && (
                  <span className="mt-1 text-[10px] font-semibold text-[#34D399]">
                    +{scoreDelta} pts
                  </span>
                )}
              </div>
            </div>

            <h1 className="mt-4 text-lg font-semibold leading-snug text-white">{scan.title}</h1>

            <div className="mt-1 inline-flex items-center gap-1.5 text-xs text-white/75">
              <MapPin className="h-3.5 w-3.5" strokeWidth={1.75} />
              <span>{scan.neighborhood}</span>
            </div>

            {activeProfileMeta && (
              <div className="mt-1.5 text-[11px] text-white/65">
                Profil Santé : <span className="font-medium text-white/90">{activeProfileMeta.label}</span>
              </div>
            )}

            {/* Badge « Logement Vérifié » + Verdict & Engine Pills */}
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
              {isVerified ? (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-white px-3.5 py-1.5 text-xs font-semibold text-[#465568] shadow-sm">
                  <ShieldCheck className="h-3.5 w-3.5 text-[#10B981]" strokeWidth={2.2} />
                  <span>Badge « Logement Vérifié »</span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3.5 py-1.5 text-xs font-semibold text-white backdrop-blur-xl">
                  <span className={`h-2 w-2 rounded-full ${verdictDot}`} />
                  <span>{verdictLabel}</span>
                </span>
              )}

              <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-black/15 px-3 py-1.5 text-[11px] text-white/80">
                {isGemini && <span className="h-1.5 w-1.5 rounded-full bg-[#10B981]" />}
                <span>{isGemini ? "IA Gemini Active" : "Moteur OMS"}</span>
              </span>
            </div>

            <div className="mt-3 text-[10px] font-medium tracking-wide text-white/55">
              Certification terrain · HomeInspector
            </div>
          </div>

          {/* 2. Clean 4-Metric Strip */}
          <div className="grid grid-cols-4 rounded-2xl border border-[#CBD5E1] bg-white py-3.5 text-center shadow-[0_6px_20px_rgba(70,85,104,0.05)] dark:border-white/[0.10] dark:bg-[#171E28]/80 dark:shadow-none">
            <div>
              <div className="text-lg font-semibold text-[#465568] dark:text-white">
                {scan.solar.solarScore}
              </div>
              <div className="mt-0.5 text-[11px] text-[#5D6A7B] dark:text-slate-400">Soleil</div>
            </div>
            <div>
              <div className="text-lg font-semibold text-[#465568] dark:text-white">
                {effAcoustic.ambientDb} dB
              </div>
              <div className="mt-0.5 text-[11px] text-[#5D6A7B] dark:text-slate-400">Son</div>
            </div>
            <div>
              <div className="text-lg font-semibold text-[#465568] dark:text-white">
                {effWall.wallScore}
              </div>
              <div className="mt-0.5 text-[11px] text-[#5D6A7B] dark:text-slate-400">Murs 360°</div>
            </div>
            <div>
              <div className="text-lg font-semibold text-[#465568] dark:text-white">
                {Math.round(scan.network.downloadMbps)}
              </div>
              <div className="mt-0.5 text-[11px] text-[#5D6A7B] dark:text-slate-400">Mbps</div>
            </div>
          </div>

          {/* 3. Focused Gemini Verdict & Negotiation Card */}
          <div className="print-card space-y-4 rounded-2xl border border-[#CBD5E1] bg-white p-5 shadow-[0_8px_24px_rgba(70,85,104,0.06)] backdrop-blur-xl dark:border-white/[0.10] dark:bg-[#171E28]/85 dark:shadow-none">
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[#7B8796] dark:text-slate-400">
                Synthèse OMS
              </div>
              <p className="mt-1.5 text-sm leading-relaxed text-[#2B3645] dark:text-slate-100">
                {displayedMatch.headlineSummary}
              </p>
            </div>

            <div className="border-t border-[#E4E7EC] pt-4 dark:border-white/[0.08]">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[#7B8796] dark:text-slate-400">
                Négociation loyer (MAD)
              </div>
              <p className="mt-1.5 text-sm leading-relaxed text-[#465568] dark:text-slate-300">
                {displayedMatch.negotiationTip}
              </p>
            </div>
          </div>

          {/* 4. Collapsible Technical Details, Radar, Simulation & Alerts */}
          <div className="rounded-2xl border border-[#CBD5E1] bg-white shadow-[0_6px_20px_rgba(70,85,104,0.05)] backdrop-blur-xl dark:border-white/[0.10] dark:bg-[#171E28]/80 dark:shadow-none">
            <button
              type="button"
              onClick={() => setDetailsOpen((v) => !v)}
              className="flex w-full items-center justify-between px-4 py-3.5 text-left text-xs font-semibold text-[#465568] dark:text-slate-100"
            >
              <span>Détails, Radar &amp; Simulation</span>
              {detailsOpen ? (
                <ChevronUp className="h-4 w-4 text-[#7B8796] dark:text-slate-400" strokeWidth={1.75} />
              ) : (
                <ChevronDown className="h-4 w-4 text-[#7B8796] dark:text-slate-400" strokeWidth={1.75} />
              )}
            </button>

            {detailsOpen && (
              <div className="space-y-5 border-t border-[#E4E7EC] p-4 dark:border-white/[0.08]">
                {/* Live Profile Switcher */}
                <div className="print:hidden">
                  <div className="mb-2 flex items-center justify-between text-[11px] text-[#5D6A7B] dark:text-slate-400">
                    <span>Profil santé</span>
                    {recomputing && (
                      <RefreshCw className="h-3.5 w-3.5 animate-spin text-[#465568] dark:text-white/70" />
                    )}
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
                            ? "bg-[#465568] font-semibold text-white dark:bg-white dark:text-[#0F141B]"
                            : "border border-[#CBD5E1] bg-[#F9FAFC] text-[#5D6A7B] hover:text-[#2B3645] dark:border-white/[0.10] dark:bg-white/[0.05] dark:text-slate-300 dark:hover:text-white"
                        }`}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* What-If Simulator */}
                <div className="print:hidden">
                  <div className="mb-2 text-[11px] text-[#5D6A7B] dark:text-slate-400">
                    Simuler des travaux
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => setSimAntiMold((v) => !v)}
                      className={`rounded-full px-3 py-1.5 text-xs font-medium transition ${
                        simAntiMold
                          ? "bg-[#465568] font-semibold text-white dark:bg-white dark:text-[#0F141B]"
                          : "border border-[#CBD5E1] bg-[#F9FAFC] text-[#5D6A7B] hover:text-[#2B3645] dark:border-white/[0.10] dark:bg-white/[0.05] dark:text-slate-300 dark:hover:text-white"
                      }`}
                    >
                      {simAntiMold ? "✓ " : "+ "}Anti-humidité
                    </button>
                    <button
                      type="button"
                      onClick={() => setSimDoubleGlazing((v) => !v)}
                      className={`rounded-full px-3 py-1.5 text-xs font-medium transition ${
                        simDoubleGlazing
                          ? "bg-[#465568] font-semibold text-white dark:bg-white dark:text-[#0F141B]"
                          : "border border-[#CBD5E1] bg-[#F9FAFC] text-[#5D6A7B] hover:text-[#2B3645] dark:border-white/[0.10] dark:bg-white/[0.05] dark:text-slate-300 dark:hover:text-white"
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
                  <div className="text-[11px] text-[#5D6A7B] dark:text-slate-400">Alertes OMS</div>
                  {displayedMatch.conditionAlerts.map((alert) => {
                    const dot =
                      alert.status === "safe"
                        ? "bg-[#10B981]"
                        : alert.status === "warning"
                        ? "bg-[#F59E0B]"
                        : "bg-[#EF4444]";
                    return (
                      <div
                        key={alert.condition}
                        className="rounded-xl border border-[#E4E7EC] bg-[#F9FAFC] px-3.5 py-2.5 dark:border-white/[0.08] dark:bg-white/[0.03]"
                      >
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-[#2B3645] dark:text-white">
                            {alert.condition}
                          </span>
                          <span className="inline-flex items-center gap-1.5 text-[11px] text-[#5D6A7B] dark:text-slate-300">
                            <span className={`h-1.5 w-1.5 rounded-full ${dot}`} />
                            {alert.badgeText}
                          </span>
                        </div>
                        <p className="mt-1 text-xs leading-relaxed text-[#5D6A7B] dark:text-slate-400">
                          {alert.reason}
                        </p>
                      </div>
                    );
                  })}
                </div>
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

          {/* 6. Interactive Nearby Amenities Arc Carousel */}
          <NearbyArcCarousel
            amenities={scan.amenities}
            propertyLat={scan.lat}
            propertyLng={scan.lng}
            neighborhood={scan.neighborhood}
          />

          {/* 7. Bottom Primary / Secondary Actions */}
          <div className="flex flex-col gap-2.5 print:hidden">
            <Link
              href="/scan"
              className="flex h-[52px] w-full items-center justify-center rounded-full bg-[#465568] px-6 text-[15px] font-semibold text-white shadow-[0_12px_30px_rgba(70,85,104,0.24)] transition hover:bg-[#374454] active:scale-[0.99] dark:bg-white dark:text-[#0F141B] dark:shadow-none dark:hover:bg-white/90"
            >
              Nouveau scan
            </Link>
            <Link
              href="/explore"
              className="flex h-12 w-full items-center justify-center rounded-full border border-[#CBD5E1] bg-white px-5 text-xs font-semibold text-[#465568] transition hover:bg-[#ECEFF3] dark:border-white/[0.14] dark:bg-white/[0.08] dark:text-white dark:backdrop-blur-xl dark:hover:bg-white/[0.14]"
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
        <div className="flex min-h-[100dvh] items-center justify-center bg-[#F4F4F4] text-xs text-[#5D6A7B] dark:bg-[#0F141B] dark:text-white/50">
          Chargement du certificat...
        </div>
      }
    >
      <ReportContent />
    </Suspense>
  );
}
