"use client";

import { Suspense, useEffect, useState } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import Link from "next/link";
import { animate, motion, useMotionValue, useReducedMotion } from "framer-motion";
import {
  ArrowLeft,
  Building2,
  ChevronDown,
  ChevronUp,
  CloudSun,
  Droplets,
  MapPin,
  Printer,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Sun,
  Volume2,
  Wifi,
  Wind,
} from "lucide-react";
import {
  computeDeterministicHealthMatch,
  FloorLevel,
  HEALTH_PROFILES,
  HealthMatchResult,
  HealthProfileId,
  PropertyScan,
  SEEDED_CASA_SCANS,
  VentilationType,
} from "@/lib/types";
import { fetchScanById, saveScanAsync } from "@/lib/storage";
import { triggerHaptic } from "@/lib/haptics";
import ScoreRadar from "@/components/ScoreRadar";
import CertificateQR from "@/components/CertificateQR";
import NearbyArcCarousel from "@/components/NearbyArcCarousel";
import HomeInspectorLogo from "@/components/HomeInspectorLogo";
import ThemeToggle from "@/components/ThemeToggle";

const HOTSPOT_ZONE_LABELS: Record<"ceiling_corner" | "window_frame" | "baseboard", string> = {
  ceiling_corner: "Angle plafond",
  window_frame: "Cadre fenêtre",
  baseboard: "Bas de mur / plinthe",
};

const HOTSPOT_STATUS_META: Record<
  "clean" | "warning" | "high_risk",
  { label: string; dotClass: string; textClass: string }
> = {
  clean: {
    label: "Sain",
    dotClass: "bg-[#10B981]",
    textClass: "text-[#059669] dark:text-[#34D399]",
  },
  warning: {
    label: "À surveiller",
    dotClass: "bg-[#F59E0B]",
    textClass: "text-[#B45309] dark:text-[#FBBF24]",
  },
  high_risk: {
    label: "Risque élevé",
    dotClass: "bg-[#EF4444]",
    textClass: "text-[#DC2626] dark:text-[#F87171]",
  },
};

const FLOOR_CHIP_LABELS: Record<FloorLevel, string> = {
  rdc: "RDC",
  middle: "Intermédiaire",
  top: "Dernier étage",
};

const VENTILATION_CHIP_LABELS: Record<VentilationType, string> = {
  mono: "1 façade",
  cross: "Traversant (2+)",
};

function getVerdictLabel(score: number): "Recommandé" | "Sous conditions" | "Déconseillé" {
  if (score >= 72) return "Recommandé";
  if (score >= 50) return "Sous conditions";
  return "Déconseillé";
}

function getBarColorClass(score: number): string {
  if (score >= 72) return "bg-[#10B981]";
  if (score >= 50) return "bg-[#F59E0B]";
  return "bg-[#EF4444]";
}

function ReportContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const reducedMotion = Boolean(useReducedMotion());
  const id = searchParams.get("id");

  const [scan, setScan] = useState<PropertyScan | null>(null);
  const [activeProfile, setActiveProfile] = useState<HealthProfileId>("standard");
  const [match, setMatch] = useState<HealthMatchResult | null>(null);
  const [recomputing, setRecomputing] = useState(false);
  const [alertsOpen, setAlertsOpen] = useState(false);

  const [simAntiMold, setSimAntiMold] = useState(false);
  const [simDoubleGlazing, setSimDoubleGlazing] = useState(false);

  const scoreMotion = useMotionValue(0);
  const [displayScore, setDisplayScore] = useState(0);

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

  const effHumidityRange: [number, number] | undefined = scan?.wall.humidityRange
    ? simAntiMold
      ? [
          Math.max(25, scan.wall.humidityRange[0] - 32),
          Math.max(31, scan.wall.humidityRange[1] - 32),
        ]
      : scan.wall.humidityRange
    : undefined;

  const effWall = scan
    ? simAntiMold
      ? {
          ...scan.wall,
          humidityRisk: Math.max(25, scan.wall.humidityRisk - 38),
          humidityRange: effHumidityRange,
          moldDetected: false,
          wallScore: Math.min(92, scan.wall.wallScore + 42),
        }
      : scan.wall
    : null;

  const effAcoustic = scan
    ? simDoubleGlazing
      ? {
          ...scan.acoustic,
          ambientDb: Math.max(36, scan.acoustic.ambientDb - 14),
          isolationGrade: "Excellente" as const,
          acousticScore: Math.min(92, scan.acoustic.acousticScore + 32),
        }
      : scan.acoustic
    : null;

  const displayedMatch =
    scan && match && effWall && effAcoustic
      ? simAntiMold || simDoubleGlazing
        ? computeDeterministicHealthMatch(
            scan.solar,
            effAcoustic,
            effWall,
            scan.network,
            activeProfile
          )
        : match
      : null;

  const score = displayedMatch?.personalMatchScore ?? 0;

  useEffect(() => {
    if (!displayedMatch) return;
    if (reducedMotion) {
      scoreMotion.set(score);
      setDisplayScore(score);
      return;
    }
    const controls = animate(scoreMotion, score, {
      duration: 0.72,
      ease: [0.22, 1, 0.36, 1],
      onUpdate: (latest) => setDisplayScore(Math.round(latest)),
    });
    return () => controls.stop();
  }, [score, displayedMatch, reducedMotion, scoreMotion]);

  const handleSwitchProfile = async (newProfile: HealthProfileId) => {
    if (!scan || newProfile === activeProfile) return;
    triggerHaptic("tap");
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

  if (!scan || !match || !effWall || !effAcoustic || !displayedMatch) return null;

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

  // OMS Humidity Comfort Scale (0%–100%) positioning
  const humidityLow = effHumidityRange ? effHumidityRange[0] : Math.max(0, effWall.humidityRisk - 3);
  const humidityHigh = effHumidityRange ? effHumidityRange[1] : Math.min(100, effWall.humidityRisk + 3);
  const humidityMid = effHumidityRange
    ? Math.round((effHumidityRange[0] + effHumidityRange[1]) / 2)
    : effWall.humidityRisk;
  const pinPercent = Math.min(86, Math.max(14, humidityMid));
  const humidityBandMeta =
    humidityMid >= 40 && humidityMid <= 60
      ? {
          label: "Idéal OMS",
          pillClass:
            "border-[#10B981]/50 bg-[#10B981] text-white shadow-[0_6px_16px_rgba(16,185,129,0.32)]",
          caretClass: "border-t-[#10B981]",
        }
      : humidityMid > 70
      ? {
          label: "Risque élevé",
          pillClass:
            "border-[#EF4444]/50 bg-[#EF4444] text-white shadow-[0_6px_16px_rgba(239,68,68,0.32)]",
          caretClass: "border-t-[#EF4444]",
        }
      : humidityMid > 60
      ? {
          label: "Vigilance",
          pillClass:
            "border-[#F59E0B]/50 bg-[#F59E0B] text-white shadow-[0_6px_16px_rgba(245,158,11,0.3)]",
          caretClass: "border-t-[#F59E0B]",
        }
      : {
          label: "Air sec",
          pillClass:
            "border-[#465568]/40 bg-[#465568] text-white shadow-[0_6px_16px_rgba(70,85,104,0.28)]",
          caretClass: "border-t-[#465568]",
        };

  const bentoMetrics = [
    {
      key: "solar",
      label: "Soleil",
      value: `${scan.solar.solarScore}`,
      unit: "/100",
      sub: `${scan.solar.sunHoursWinter}h hiver`,
      score: scan.solar.solarScore,
      icon: Sun,
    },
    {
      key: "acoustic",
      label: "Son",
      value: `${effAcoustic.ambientDb}`,
      unit: " dB",
      sub: effAcoustic.isolationGrade,
      score: effAcoustic.acousticScore,
      icon: Volume2,
    },
    {
      key: "wall",
      label: "Murs",
      value: effHumidityRange ? `${effHumidityRange[0]}–${effHumidityRange[1]}%` : `${effWall.wallScore}`,
      unit: effHumidityRange ? "" : "/100",
      sub: effHumidityRange ? `Score ${effWall.wallScore}/100` : `Hum. ${effWall.humidityRisk}%`,
      score: effWall.wallScore,
      icon: Droplets,
    },
    {
      key: "network",
      label: "Réseau",
      value: `${Math.round(scan.network.downloadMbps)}`,
      unit: " Mbps",
      sub: scan.network.effectiveType,
      score: scan.network.networkScore,
      icon: Wifi,
    },
  ];

  return (
    <div className="relative min-h-[100dvh] w-full overflow-x-hidden bg-[#F4F4F4] text-[#2B3645] transition-colors dark:bg-[#0F141B] dark:text-white lg:px-6 lg:py-8">
      <div className="relative mx-auto flex min-h-[100dvh] w-full flex-col bg-[#F4F4F4] dark:bg-[#0F141B] sm:max-w-[460px] sm:py-6 lg:min-h-0 lg:max-w-5xl lg:py-0">
        {/* Top Floating Bar with HomeInspector Lockup + Theme Toggle + Print */}
        <header className="flex items-center justify-between gap-2 px-5 pt-5 print:hidden sm:px-0 sm:pt-0 lg:mb-6">
          <button
            type="button"
            onClick={() => router.push("/explore")}
            aria-label="Retour à la carte"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-[#CBD5E1] bg-white/90 text-[#465568] shadow-[0_4px_14px_rgba(70,85,104,0.08)] backdrop-blur-xl transition hover:bg-white active:scale-95 dark:border-white/[0.14] dark:bg-white/[0.08] dark:text-white dark:shadow-none dark:hover:bg-white/[0.14]"
          >
            <ArrowLeft className="h-[18px] w-[18px]" strokeWidth={1.75} />
          </button>

          <HomeInspectorLogo variant="lockup" className="h-4 w-auto max-w-[185px] sm:h-5" />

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

        {/* Responsive Editorial Bento Grid: 1-Col Mobile -> 2-Col Desktop (max-w-5xl) */}
        <div className="grid grid-cols-1 gap-5 px-5 pb-10 pt-5 sm:px-0 lg:grid-cols-12 lg:items-start lg:gap-6 lg:pt-0">
          {/* LEFT COLUMN (lg:col-span-5, sticky): Certificate + Live What-If Simulator + QR */}
          <div className="flex flex-col gap-5 lg:sticky lg:top-6 lg:col-span-5">
            {/* 1. Signature HomeInspector "Diagnostic Home Score" Certificate Card */}
            <div className="print-card relative overflow-hidden rounded-[28px] bg-[#465568] p-6 text-center text-white shadow-[0_20px_50px_rgba(70,85,104,0.28)] dark:border dark:border-white/[0.14] dark:bg-gradient-to-b dark:from-[#2B394B] dark:to-[#1B2431] dark:shadow-[0_22px_54px_rgba(0,0,0,0.55)]">
              <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-[0.14em] text-white/70">
                <span>Diagnostic Home Score · HomeInspector</span>
                <HomeInspectorLogo variant="mark" tone="light" className="h-3.5 w-auto opacity-85" />
              </div>

              {/* Animated Circular Score Ring & Count-Up */}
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
                  <motion.circle
                    cx="68"
                    cy="68"
                    r={gaugeRadius}
                    fill="none"
                    stroke={ringStroke}
                    strokeWidth="9"
                    strokeLinecap="round"
                    strokeDasharray={gaugeCirc}
                    initial={{ strokeDashoffset: gaugeCirc }}
                    animate={{ strokeDashoffset: gaugeOffset }}
                    transition={
                      reducedMotion
                        ? { duration: 0 }
                        : { duration: 0.78, ease: [0.22, 1, 0.36, 1] }
                    }
                  />
                </svg>
                <div className="absolute flex flex-col items-center">
                  <div className="tabular-nums text-[42px] font-bold leading-none tracking-[-0.04em] text-white">
                    {displayScore}
                    <span className="text-base font-medium text-white/55">/100</span>
                  </div>
                  {scoreDelta > 0 && (
                    <span className="tabular-nums mt-1 text-[10px] font-semibold text-[#34D399]">
                      +{scoreDelta} pts simulés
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
                  Profil Santé :{" "}
                  <span className="font-medium text-white/90">{activeProfileMeta.label}</span>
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

                <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-black/15 px-3 py-1.5 text-[11px] text-white/85">
                  {isGemini && <span className="h-1.5 w-1.5 rounded-full bg-[#10B981]" />}
                  <span>{isGemini ? "IA Gemini Active" : "Moteur OMS"}</span>
                </span>
              </div>

              <div className="mt-3 text-[10px] font-medium tracking-wide text-white/55">
                Certification terrain · HomeInspector
              </div>
            </div>

            {/* 2. Live What-If Work Simulator (Directly Accessible) */}
            <div className="print:hidden rounded-2xl border border-[#CBD5E1] bg-white p-4 shadow-[0_6px_20px_rgba(70,85,104,0.06)] dark:border-white/[0.10] dark:bg-[#171E28]/85 dark:shadow-none">
              <div className="flex items-center justify-between gap-2">
                <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#2B3645] dark:text-white">
                  <Sparkles className="h-3.5 w-3.5 text-[#10B981]" strokeWidth={2} />
                  <span>Simulateur de travaux (Live)</span>
                </div>
                {scoreDelta > 0 && (
                  <span className="tabular-nums rounded-full bg-[#10B981]/12 px-2 py-0.5 text-[10px] font-semibold text-[#059669] dark:text-[#34D399]">
                    +{scoreDelta} pts
                  </span>
                )}
              </div>
              <p className="mt-1 text-[11px] text-[#5D6A7B] dark:text-slate-400">
                Testez l&apos;impact immédiat sur votre score et la compatibilité OMS.
              </p>

              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  aria-pressed={simAntiMold}
                  onClick={() => {
                    triggerHaptic("tap");
                    setSimAntiMold((v) => !v);
                  }}
                  className={`rounded-full px-3.5 py-2 text-xs font-semibold transition active:scale-[0.97] ${
                    simAntiMold
                      ? "bg-[#465568] text-white shadow-[0_6px_16px_rgba(70,85,104,0.22)] dark:bg-white dark:text-[#0F141B] dark:shadow-none"
                      : "border border-[#CBD5E1] bg-[#F9FAFC] text-[#465568] hover:border-[#465568]/45 dark:border-white/[0.12] dark:bg-white/[0.05] dark:text-slate-200 dark:hover:border-white/25"
                  }`}
                >
                  {simAntiMold ? "✓ " : "+ "}Anti-humidité
                </button>
                <button
                  type="button"
                  aria-pressed={simDoubleGlazing}
                  onClick={() => {
                    triggerHaptic("tap");
                    setSimDoubleGlazing((v) => !v);
                  }}
                  className={`rounded-full px-3.5 py-2 text-xs font-semibold transition active:scale-[0.97] ${
                    simDoubleGlazing
                      ? "bg-[#465568] text-white shadow-[0_6px_16px_rgba(70,85,104,0.22)] dark:bg-white dark:text-[#0F141B] dark:shadow-none"
                      : "border border-[#CBD5E1] bg-[#F9FAFC] text-[#465568] hover:border-[#465568]/45 dark:border-white/[0.12] dark:bg-white/[0.05] dark:text-slate-200 dark:hover:border-white/25"
                  }`}
                >
                  {simDoubleGlazing ? "✓ " : "+ "}Double vitrage
                </button>
              </div>
            </div>

            {/* 3. QR Certificate (Left Column on Desktop, stays cleanly anchored) */}
            <CertificateQR
              scanId={scan.id}
              title={scan.title}
              neighborhood={scan.neighborhood}
              score={score}
              verdict={verdictLabel}
            />
          </div>

          {/* RIGHT COLUMN (lg:col-span-7): Profile Switcher, 4-Metric Bento, OMS Humidity Gauge, Verdict, Hotspots, Radar, Alerts & Nearby */}
          <div className="flex flex-col gap-5 lg:col-span-7">
            {/* Directly Accessible Live Health Profile Switcher */}
            <div className="print:hidden rounded-2xl border border-[#CBD5E1] bg-white p-4 shadow-[0_6px_20px_rgba(70,85,104,0.05)] dark:border-white/[0.10] dark:bg-[#171E28]/85 dark:shadow-none">
              <div className="mb-2.5 flex items-center justify-between text-xs">
                <span className="font-semibold text-[#2B3645] dark:text-white">
                  Profil santé appliqué
                </span>
                {recomputing && (
                  <span className="inline-flex items-center gap-1.5 text-[11px] text-[#5D6A7B] dark:text-slate-300">
                    <RefreshCw className="h-3 w-3 animate-spin" />
                    <span>Recalcul...</span>
                  </span>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {HEALTH_PROFILES.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    aria-pressed={activeProfile === p.id}
                    onClick={() => handleSwitchProfile(p.id)}
                    disabled={recomputing}
                    className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition active:scale-[0.98] disabled:opacity-60 ${
                      activeProfile === p.id
                        ? "bg-[#465568] font-semibold text-white shadow-sm dark:bg-white dark:text-[#0F141B]"
                        : "border border-[#CBD5E1] bg-[#F9FAFC] text-[#5D6A7B] hover:border-[#465568]/40 hover:text-[#2B3645] dark:border-white/[0.12] dark:bg-white/[0.05] dark:text-slate-300 dark:hover:text-white"
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            {/* 4-Metric Bento Cards with Icons, tabular-nums & Animated Color Progress Bars */}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {bentoMetrics.map((m) => {
                const Icon = m.icon;
                const barClass = getBarColorClass(m.score);
                return (
                  <div
                    key={m.key}
                    className="print-card flex flex-col justify-between rounded-2xl border border-[#CBD5E1] bg-white p-3.5 shadow-[0_6px_20px_rgba(70,85,104,0.05)] dark:border-white/[0.10] dark:bg-[#171E28]/85 dark:shadow-none"
                  >
                    <div className="flex items-center justify-between text-[#5D6A7B] dark:text-slate-400">
                      <span className="text-[11px] font-semibold">{m.label}</span>
                      <Icon className="h-3.5 w-3.5 text-[#465568] dark:text-slate-300" strokeWidth={1.9} />
                    </div>
                    <div className="mt-2">
                      <div className="tabular-nums text-lg font-bold leading-tight text-[#2B3645] dark:text-white">
                        {m.value}
                        {m.unit && (
                          <span className="text-xs font-medium text-[#7B8796] dark:text-slate-400">
                            {m.unit}
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 truncate text-[10px] text-[#5D6A7B] dark:text-slate-400">
                        {m.sub}
                      </div>
                    </div>
                    <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-[#E4E7EC] dark:bg-white/[0.08]">
                      <motion.div
                        initial={{ width: 0 }}
                        animate={{ width: `${Math.max(8, Math.min(100, m.score))}%` }}
                        transition={
                          reducedMotion
                            ? { duration: 0 }
                            : { duration: 0.65, ease: [0.22, 1, 0.36, 1] }
                        }
                        className={`h-full rounded-full ${barClass}`}
                      />
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Diagnostic Humidité Multi-Signaux + Interactive OMS Humidity Comfort Scale (0–100%) */}
            <div className="print-card space-y-4 rounded-2xl border border-[#CBD5E1] bg-white p-5 shadow-[0_8px_24px_rgba(70,85,104,0.06)] dark:border-white/[0.10] dark:bg-[#171E28]/85 dark:shadow-none">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-semibold text-[#2B3645] dark:text-white">
                  <Droplets className="h-4 w-4 text-[#10B981]" strokeWidth={2} />
                  <span>Diagnostic Humidité Multi-Signaux</span>
                </div>
                {typeof scan.wall.confidenceScore === "number" && (
                  <span
                    title="Indice de confiance multi-signaux"
                    className="tabular-nums inline-flex items-center gap-1.5 rounded-full border border-[#CBD5E1] bg-[#F9FAFC] px-2.5 py-1 text-[11px] font-semibold text-[#465568] dark:border-white/[0.14] dark:bg-white/[0.08] dark:text-white"
                  >
                    <span className="h-1.5 w-1.5 rounded-full bg-[#10B981]" />
                    <span>Fiabilité {scan.wall.confidenceScore}%</span>
                  </span>
                )}
              </div>

              {/* Interactive OMS Humidity Comfort Scale (0%–100%) */}
              <div className="rounded-2xl border border-[#E4E7EC] bg-[#F9FAFC] px-4 pb-3.5 pt-11 dark:border-white/[0.08] dark:bg-[#121822]">
                <div className="relative">
                  {/* Floating Pill Pin Pointing Directly to Calibrated Range */}
                  <motion.div
                    initial={false}
                    animate={{ left: `${pinPercent}%` }}
                    transition={
                      reducedMotion
                        ? { duration: 0 }
                        : { type: "spring", stiffness: 320, damping: 28 }
                    }
                    className="absolute -top-9 z-10 -translate-x-1/2"
                  >
                    <div
                      className={`tabular-nums inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1 text-[11px] font-bold ${humidityBandMeta.pillClass}`}
                    >
                      <span>
                        {effHumidityRange
                          ? `${effHumidityRange[0]}–${effHumidityRange[1]}%`
                          : `${effWall.humidityRisk}%`}
                      </span>
                      <span className="text-[9px] font-medium opacity-90">
                        · {humidityBandMeta.label}
                      </span>
                    </div>
                    <div
                      className={`mx-auto h-0 w-0 border-x-[5px] border-t-[5px] border-x-transparent ${humidityBandMeta.caretClass}`}
                    />
                  </motion.div>

                  {/* Segmented OMS Track: 0-40 Dry | 40-60 Ideal Green | 60-70 Amber | 70-100 Red */}
                  <div className="relative flex h-3 w-full overflow-hidden rounded-full bg-[#E2E8F0] dark:bg-white/[0.08]">
                    <div className="h-full w-[40%] bg-sky-400/45 dark:bg-sky-400/30" />
                    <div className="h-full w-[20%] bg-[#10B981]/85" />
                    <div className="h-full w-[10%] bg-[#F59E0B]/90" />
                    <div className="h-full w-[30%] bg-[#EF4444]/85" />

                    {/* Highlighted Apartment Humidity Range Overlay Band */}
                    <motion.div
                      initial={false}
                      animate={{
                        left: `${humidityLow}%`,
                        width: `${Math.max(4, humidityHigh - humidityLow)}%`,
                      }}
                      transition={
                        reducedMotion
                          ? { duration: 0 }
                          : { type: "spring", stiffness: 320, damping: 28 }
                      }
                      className="absolute inset-y-0 rounded-full border-2 border-white bg-white/30 shadow-[0_0_10px_rgba(255,255,255,0.65)]"
                    />
                  </div>

                  {/* Numeric Axis Ticks */}
                  <div className="tabular-nums relative mt-2 h-4 text-[10px] font-medium text-[#7B8796] dark:text-slate-400">
                    <span className="absolute left-0">0%</span>
                    <span className="absolute left-[40%] -translate-x-1/2 font-semibold text-[#059669] dark:text-[#34D399]">
                      40%
                    </span>
                    <span className="absolute left-[60%] -translate-x-1/2 font-semibold text-[#059669] dark:text-[#34D399]">
                      60%
                    </span>
                    <span className="absolute left-[70%] -translate-x-1/2 text-[#B45309] dark:text-[#FBBF24]">
                      70%
                    </span>
                    <span className="absolute right-0">100%</span>
                  </div>
                </div>

                <div className="mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-[#E4E7EC] pt-2 text-[10px] text-[#5D6A7B] dark:border-white/[0.07] dark:text-slate-400">
                  <span className="inline-flex items-center gap-1">
                    <span className="h-1.5 w-1.5 rounded-full bg-[#10B981]" />
                    <span>40–60% Idéal OMS</span>
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="h-1.5 w-1.5 rounded-full bg-[#F59E0B]" />
                    <span>60–70% Vigilance</span>
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="h-1.5 w-1.5 rounded-full bg-[#EF4444]" />
                    <span>&gt;70% Risque élevé</span>
                  </span>
                </div>
              </div>

              {/* 3 Inspected Hotspot Zones */}
              {scan.wall.hotspotFindings && scan.wall.hotspotFindings.length > 0 && (
                <div className="grid gap-2 sm:grid-cols-3">
                  {scan.wall.hotspotFindings.map((finding) => {
                    const meta = HOTSPOT_STATUS_META[finding.status];
                    return (
                      <div
                        key={finding.zone}
                        className="rounded-xl border border-[#E4E7EC] bg-[#F9FAFC] p-3 dark:border-white/[0.08] dark:bg-white/[0.03]"
                      >
                        <div className="flex items-center justify-between gap-1.5 text-xs">
                          <span className="font-semibold text-[#2B3645] dark:text-white">
                            {HOTSPOT_ZONE_LABELS[finding.zone]}
                          </span>
                        </div>
                        <div
                          className={`mt-1 inline-flex items-center gap-1.5 text-[10px] font-semibold ${meta.textClass}`}
                        >
                          <span className={`h-1.5 w-1.5 rounded-full ${meta.dotClass}`} />
                          <span>{meta.label}</span>
                        </div>
                        <p className="mt-1.5 text-[11px] leading-relaxed text-[#5D6A7B] dark:text-slate-400">
                          {finding.note}
                        </p>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Physical Calibration Context Chips */}
              {(scan.wall.weatherBaseline7d || scan.wall.buildingPhysics) && (
                <div className="flex flex-wrap gap-1.5">
                  {scan.wall.weatherBaseline7d && (
                    <span className="tabular-nums inline-flex items-center gap-1.5 rounded-full border border-[#CBD5E1] bg-[#F9FAFC] px-2.5 py-1 text-[11px] font-medium text-[#465568] dark:border-white/[0.12] dark:bg-white/[0.05] dark:text-slate-200">
                      <CloudSun className="h-3 w-3 text-[#10B981]" strokeWidth={2} />
                      <span>
                        Météo 7j (Moy. {scan.wall.weatherBaseline7d.avgHumidity7d}% · Rosée{" "}
                        {scan.wall.weatherBaseline7d.avgDewPoint7d}°C)
                      </span>
                    </span>
                  )}
                  {scan.wall.buildingPhysics && (
                    <>
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-[#CBD5E1] bg-[#F9FAFC] px-2.5 py-1 text-[11px] font-medium text-[#465568] dark:border-white/[0.12] dark:bg-white/[0.05] dark:text-slate-200">
                        <Building2 className="h-3 w-3 text-[#5D6A7B] dark:text-slate-300" strokeWidth={2} />
                        <span>Étage : {FLOOR_CHIP_LABELS[scan.wall.buildingPhysics.floor]}</span>
                      </span>
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-[#CBD5E1] bg-[#F9FAFC] px-2.5 py-1 text-[11px] font-medium text-[#465568] dark:border-white/[0.12] dark:bg-white/[0.05] dark:text-slate-200">
                        <Wind className="h-3 w-3 text-[#5D6A7B] dark:text-slate-300" strokeWidth={2} />
                        <span>
                          Ventilation :{" "}
                          {VENTILATION_CHIP_LABELS[scan.wall.buildingPhysics.ventilation]}
                        </span>
                      </span>
                    </>
                  )}
                </div>
              )}
            </div>

            {/* Gemini Verdict & Negotiation Card */}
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

            {/* Radar Chart Card */}
            <div className="print-card rounded-2xl border border-[#CBD5E1] bg-white p-4 shadow-[0_6px_20px_rgba(70,85,104,0.05)] dark:border-white/[0.10] dark:bg-[#171E28]/85 dark:shadow-none">
              <div className="mb-1 text-xs font-semibold text-[#465568] dark:text-slate-100">
                Profil sensoriel 4 axes
              </div>
              <ScoreRadar
                solar={scan.solar.solarScore}
                acoustic={effAcoustic.acousticScore}
                wall={effWall.wallScore}
                network={scan.network.networkScore}
              />
            </div>

            {/* Cleanly Expandable Detailed OMS Condition Alerts */}
            <div className="rounded-2xl border border-[#CBD5E1] bg-white shadow-[0_6px_20px_rgba(70,85,104,0.05)] backdrop-blur-xl dark:border-white/[0.10] dark:bg-[#171E28]/80 dark:shadow-none">
              <button
                type="button"
                onClick={() => setAlertsOpen((v) => !v)}
                className="flex w-full items-center justify-between px-4 py-3.5 text-left text-xs font-semibold text-[#465568] dark:text-slate-100"
              >
                <span>
                  Alertes OMS détaillées ({displayedMatch.conditionAlerts.length})
                </span>
                {alertsOpen ? (
                  <ChevronUp className="h-4 w-4 text-[#7B8796] dark:text-slate-400" strokeWidth={1.75} />
                ) : (
                  <ChevronDown className="h-4 w-4 text-[#7B8796] dark:text-slate-400" strokeWidth={1.75} />
                )}
              </button>

              {alertsOpen && (
                <div className="space-y-2 border-t border-[#E4E7EC] p-4 dark:border-white/[0.08]">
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
                          <span className="inline-flex shrink-0 items-center gap-1.5 text-[11px] text-[#5D6A7B] dark:text-slate-300">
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
              )}
            </div>

            {/* Interactive Nearby Amenities Arc Carousel */}
            <NearbyArcCarousel
              amenities={scan.amenities}
              propertyLat={scan.lat}
              propertyLng={scan.lng}
              neighborhood={scan.neighborhood}
            />

            {/* Bottom Primary / Secondary Actions */}
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 print:hidden">
              <Link
                href="/scan"
                className="flex h-[52px] w-full items-center justify-center rounded-full bg-[#465568] px-6 text-[15px] font-semibold text-white shadow-[0_12px_30px_rgba(70,85,104,0.24)] transition hover:bg-[#374454] active:scale-[0.99] dark:bg-white dark:text-[#0F141B] dark:shadow-none dark:hover:bg-white/90"
              >
                Nouveau scan
              </Link>
              <Link
                href="/explore"
                className="flex h-[52px] w-full items-center justify-center rounded-full border border-[#CBD5E1] bg-white px-5 text-sm font-semibold text-[#465568] transition hover:bg-[#ECEFF3] dark:border-white/[0.14] dark:bg-white/[0.08] dark:text-white dark:backdrop-blur-xl dark:hover:bg-white/[0.14]"
              >
                Explorer Casablanca
              </Link>
            </div>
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
