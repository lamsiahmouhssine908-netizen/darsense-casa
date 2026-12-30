"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import Link from "next/link";
import { AnimatePresence, animate, motion, useMotionValue, useReducedMotion } from "framer-motion";
import {
  AlertTriangle,
  ArrowLeft,
  Building2,
  Bus,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CloudSun,
  Compass,
  Droplets,
  GraduationCap,
  HeartPulse,
  Lightbulb,
  MapPin,
  Pill,
  Printer,
  RefreshCw,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Sun,
  Trees,
  Volume2,
  Wifi,
  Wind,
} from "lucide-react";
import {
  AmenityItem,
  computeDeterministicHealthMatch,
  FloorLevel,
  HEALTH_PROFILES,
  HealthMatchResult,
  HealthProfileId,
  NeighborhoodCategoryCoverage,
  NeighborhoodInsights,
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

const CORE_NEIGHBORHOOD_CATEGORIES: {
  type: AmenityItem["type"];
  label: string;
  icon: typeof Pill;
}[] = [
  { type: "pharmacy", label: "Pharmacies", icon: Pill },
  { type: "school", label: "Écoles", icon: GraduationCap },
  { type: "transit", label: "Transports", icon: Bus },
  { type: "supermarket", label: "Commerces", icon: ShoppingBag },
  { type: "park", label: "Parcs", icon: Trees },
  { type: "clinic", label: "Cliniques", icon: HeartPulse },
];

function formatDistanceShort(meters: number): string {
  if (meters >= 1000) {
    return `${(meters / 1000).toFixed(1).replace(".", ",")} km`;
  }
  return `${Math.round(meters)} m`;
}

function formatRadiusLabel(radiusM: number): string {
  return `${(radiusM / 1000).toFixed(1).replace(".", ",")} km`;
}

function getProfileTailoredAdvice(
  insights: NeighborhoodInsights,
  profile: HealthProfileId
): string | null {
  if (!insights.live) return null;
  const byType = new Map<AmenityItem["type"], NeighborhoodCategoryCoverage>(
    insights.categories.map((c) => [c.type, c])
  );
  const pharmacy = byType.get("pharmacy");
  const park = byType.get("park");
  const transit = byType.get("transit");
  const clinic = byType.get("clinic");
  const supermarket = byType.get("supermarket");

  if (profile === "asthma") {
    if (pharmacy && pharmacy.count > 0 && park && park.count > 0 && pharmacy.nearestDistanceM !== undefined) {
      return `Profil Asthme : accès rapide à ${pharmacy.nearestName || "une pharmacie"} (${formatDistanceShort(
        pharmacy.nearestDistanceM
      )}) et présence d'un espace vert à proximité (${park.nearestName || "parc"}) pour un meilleur confort respiratoire.`;
    }
    if (pharmacy && pharmacy.count > 0 && (!park || park.count === 0)) {
      return `Profil Asthme : pharmacie proche disponible (${pharmacy.nearestName}), mais aucun espace vert recensé — privilégiez une bonne aération transversale et une filtration d'air intérieure.`;
    }
    return "Profil Asthme : aucune pharmacie n'est recensée à pied dans ce rayon — repérez la pharmacie de garde la plus proche avant de louer.";
  }

  if (profile === "rheumatism") {
    if (transit && transit.count > 0 && ((pharmacy && pharmacy.count > 0) || (clinic && clinic.count > 0))) {
      return "Profil Rhumatisme : transports et services de santé accessibles à proximité, ce qui limite les longs trajets à pied par temps humide ou frais.";
    }
    return "Profil Rhumatisme : peu de transports ou centres de soins recensés à pied — vérifiez la facilité d'accès en taxi/voiture pour les journées froides et humides.";
  }

  if (profile === "telework") {
    if (supermarket && supermarket.count > 0) {
      return `Profil Télétravail : commerces du quotidien accessibles (${supermarket.nearestName || "alimentation"}) pour gérer facilement vos pauses sans longs déplacements.`;
    }
    return "Profil Télétravail : peu de commerces alimentaires recensés à pied — vérifiez la couverture de livraison et les commerces de quartier sur place.";
  }

  return null;
}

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

function getAmbientToneClass(score: number): string {
  if (score >= 72) return "hp-ambient-emerald";
  if (score >= 50) return "hp-ambient-amber";
  return "hp-ambient-rose";
}

function getMetricBadgeTone(score: number): string {
  if (score >= 72) {
    return "border-[#10B981]/30 bg-[#10B981]/12 text-[#059669] dark:border-[#10B981]/35 dark:bg-[#10B981]/15 dark:text-[#34D399]";
  }
  if (score >= 50) {
    return "border-[#F59E0B]/30 bg-[#F59E0B]/12 text-[#B45309] dark:border-[#F59E0B]/35 dark:bg-[#F59E0B]/15 dark:text-[#FBBF24]";
  }
  return "border-[#F43F5E]/30 bg-[#F43F5E]/12 text-[#BE123C] dark:border-[#F43F5E]/35 dark:bg-[#F43F5E]/15 dark:text-[#FB7185]";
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
  const [refreshingNeighborhood, setRefreshingNeighborhood] = useState(false);
  const [alertsOpen, setAlertsOpen] = useState(false);
  const [reportMode, setReportMode] = useState<"simple" | "expert">("expert");
  const autoFetchedNeighborhoodRef = useRef<Set<string>>(new Set());

  const [simAntiMold, setSimAntiMold] = useState(false);
  const [simDoubleGlazing, setSimDoubleGlazing] = useState(false);
  const [simVmc, setSimVmc] = useState(false);

  const scoreMotion = useMotionValue(0);
  const [displayScore, setDisplayScore] = useState(0);

  useEffect(() => {
    let mounted = true;
    (async () => {
      const targetId = id || SEEDED_CASA_SCANS[0].id;
      const found = (await fetchScanById(targetId)) || SEEDED_CASA_SCANS[0];
      if (!mounted) return;
      setScan(found);
      setActiveProfile(found.profile);
      setMatch(found.healthMatch);
    })();
    return () => {
      mounted = false;
    };
  }, [id]);

  const refreshNeighborhoodLive = useCallback(
    async (targetScan: PropertyScan, fromUserAction: boolean) => {
      setRefreshingNeighborhood(true);
      try {
        const res = await fetch("/api/neighborhood", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ lat: targetScan.lat, lng: targetScan.lng }),
        });
        if (!res.ok) throw new Error("neighborhood_fetch_failed");

        const data = (await res.json()) as {
          amenities?: AmenityItem[];
          live?: boolean;
          neighborhoodInsights?: NeighborhoodInsights;
        };

        const liveSuccess = Boolean(data.live);
        const nextAmenities =
          liveSuccess || targetScan.amenities.length === 0
            ? Array.isArray(data.amenities)
              ? data.amenities
              : []
            : targetScan.amenities;

        const updatedScan: PropertyScan = {
          ...targetScan,
          amenities: nextAmenities,
          neighborhoodInsights: data.neighborhoodInsights ?? targetScan.neighborhoodInsights,
        };

        setScan((prev) => (prev && prev.id === targetScan.id ? updatedScan : prev));
        if (liveSuccess) {
          await saveScanAsync(updatedScan);
          if (fromUserAction) triggerHaptic("success");
        }
      } catch {
        if (fromUserAction) {
          setScan((prev) =>
            prev && prev.id === targetScan.id
              ? {
                  ...prev,
                  neighborhoodInsights: prev.neighborhoodInsights ?? {
                    live: false,
                    searchRadiusM: 1500,
                    coverageScore: 0,
                    categories: [],
                    strengths: [],
                    weaknesses: [
                      "Impossible de contacter la base cartographique OpenStreetMap pour le moment.",
                    ],
                    advice: [
                      "Vérifiez votre connexion et cliquez sur « Actualiser » pour relancer la recherche.",
                    ],
                  },
                }
              : prev
          );
        }
      } finally {
        setRefreshingNeighborhood(false);
      }
    },
    []
  );

  useEffect(() => {
    if (!scan) return;
    if (scan.neighborhoodInsights?.live) return;
    if (autoFetchedNeighborhoodRef.current.has(scan.id)) return;
    autoFetchedNeighborhoodRef.current.add(scan.id);
    void refreshNeighborhoodLive(scan, false);
  }, [scan, refreshNeighborhoodLive]);

  const effHumidityRange: [number, number] | undefined = scan?.wall.humidityRange
    ? simAntiMold
      ? [
          Math.max(25, scan.wall.humidityRange[0] - 32),
          Math.max(31, scan.wall.humidityRange[1] - 32),
        ]
      : scan.wall.humidityRange
    : undefined;

  const effWall = scan
    ? simAntiMold || simVmc
      ? {
          ...scan.wall,
          humidityRisk: Math.max(
            22,
            scan.wall.humidityRisk - (simAntiMold ? 38 : 0) - (simVmc ? 14 : 0)
          ),
          humidityRange: effHumidityRange,
          moldDetected: simAntiMold ? false : scan.wall.moldDetected,
          wallScore: Math.min(
            95,
            scan.wall.wallScore + (simAntiMold ? 42 : 0) + (simVmc ? 12 : 0)
          ),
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
      ? simAntiMold || simDoubleGlazing || simVmc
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
  const estKwhSavedYear =
    (simDoubleGlazing ? 520 : 0) + (simAntiMold ? 210 : 0) + (simVmc ? 190 : 0);
  const estCo2SavedKg = Math.round(estKwhSavedYear * 0.62);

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
          neighborhoodInsights: scan.neighborhoodInsights,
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

  const acousticUnit = effAcoustic.weighting === "dBA" ? " dBA" : " dB";
  const acousticDisplayVal = effAcoustic.leqDb ?? effAcoustic.ambientDb;

  const bentoMetrics = [
    {
      key: "solar",
      label: "Soleil",
      value: `${scan.solar.solarScore}`,
      unit: "/100",
      sub:
        typeof scan.solar.sunHoursSummer === "number"
          ? `${scan.solar.sunHoursWinter}h hiv · ${scan.solar.sunHoursSummer}h été`
          : `${scan.solar.sunHoursWinter}h hiver`,
      score: scan.solar.solarScore,
      icon: Sun,
    },
    {
      key: "acoustic",
      label: "Son",
      value: `${acousticDisplayVal}`,
      unit: acousticUnit,
      sub:
        typeof effAcoustic.l90Db === "number"
          ? `Fond L90 ${effAcoustic.l90Db} dBA`
          : effAcoustic.isolationGrade,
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
      value: `${scan.network.downloadMbps}`,
      unit: " Mbps",
      sub:
        typeof scan.network.jitterMs === "number"
          ? `Ping ${scan.network.pingMs} / Jitter ${scan.network.jitterMs} ms`
          : `Ping ${scan.network.pingMs} ms · ${scan.network.effectiveType}`,
      score: scan.network.networkScore,
      icon: Wifi,
    },
  ];

  const verdictAmbientClass = getAmbientToneClass(score);

  const keyMetricsStrip = [
    {
      key: "sun",
      label: "Soleil",
      value: `${scan.solar.sunHoursWinter}h/j`,
      caption: scan.solar.orientation,
      score: scan.solar.solarScore,
      icon: Sun,
    },
    {
      key: "sound",
      label: "Son",
      value: `${acousticDisplayVal}${acousticUnit}`,
      caption: effAcoustic.isolationGrade,
      score: effAcoustic.acousticScore,
      icon: Volume2,
    },
    {
      key: "humidity",
      label: "Humidité",
      value: effHumidityRange
        ? `${effHumidityRange[0]}–${effHumidityRange[1]}%`
        : `${effWall.humidityRisk}%`,
      caption: humidityBandMeta.label,
      score: effWall.wallScore,
      icon: Droplets,
    },
  ];

  const layoutTransition = reducedMotion
    ? { duration: 0 }
    : { type: "spring" as const, stiffness: 320, damping: 32, mass: 0.9 };

  const insights = scan.neighborhoodInsights;
  const coverageByType = new Map<AmenityItem["type"], NeighborhoodCategoryCoverage>(
    (insights?.categories ?? []).map((c) => [c.type, c])
  );
  const profileNeighborhoodAdvice = insights
    ? getProfileTailoredAdvice(insights, activeProfile)
    : null;
  const combinedNeighborhoodAdvice = insights
    ? [
        ...(profileNeighborhoodAdvice ? [profileNeighborhoodAdvice] : []),
        ...insights.advice.filter((item) => item !== profileNeighborhoodAdvice),
      ].slice(0, 4)
    : [];
  const neighborhoodScoreClass =
    insights && insights.coverageScore >= 70
      ? "border-[#10B981]/30 bg-[#10B981]/12 text-[#059669] dark:border-[#10B981]/30 dark:bg-[#10B981]/15 dark:text-[#34D399]"
      : insights && insights.coverageScore >= 45
      ? "border-[#F59E0B]/30 bg-[#F59E0B]/12 text-[#B45309] dark:border-[#F59E0B]/30 dark:bg-[#F59E0B]/15 dark:text-[#FBBF24]"
      : "border-[#EF4444]/30 bg-[#EF4444]/10 text-[#DC2626] dark:border-[#EF4444]/30 dark:bg-[#EF4444]/15 dark:text-[#F87171]";

  const handleManualNeighborhoodRefresh = async () => {
    triggerHaptic("tap");
    await refreshNeighborhoodLive(scan, true);
  };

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
              <div className="relative mx-auto mt-4 flex h-[144px] w-[144px] items-center justify-center">
                <svg className="h-[144px] w-[144px] -rotate-90" viewBox="0 0 136 136">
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
                  <div className="tabular-nums text-[46px] font-extrabold leading-none tracking-[-0.045em] text-white drop-shadow-[0_2px_12px_rgba(0,0,0,0.24)]">
                    {displayScore}
                  </div>
                  <span className="tabular-nums mt-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-white/60">
                    / 100
                  </span>
                </div>

                {/* Animated Floating Emerald Delta Pill when Simulator Boosts Score */}
                <AnimatePresence>
                  {scoreDelta > 0 && (
                    <motion.div
                      key={`hero-delta-${scoreDelta}`}
                      initial={reducedMotion ? { opacity: 1 } : { opacity: 0, scale: 0.65, y: 10 }}
                      animate={{ opacity: 1, scale: 1, y: 0 }}
                      exit={reducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.75, y: -6 }}
                      transition={
                        reducedMotion
                          ? { duration: 0 }
                          : { type: "spring", stiffness: 460, damping: 24, mass: 0.75 }
                      }
                      className="tabular-nums pointer-events-none absolute -right-5 top-1 z-20 inline-flex items-center gap-1 rounded-full border border-emerald-200/45 bg-[#10B981] px-2.5 py-1 text-[11px] font-bold text-white shadow-[0_8px_22px_rgba(16,185,129,0.5)]"
                    >
                      <span>+{scoreDelta} pts</span>
                    </motion.div>
                  )}
                </AnimatePresence>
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
                  <span>Simulateur Rénovation Bas-CO₂ (Live)</span>
                </div>
                <AnimatePresence>
                  {scoreDelta > 0 && (
                    <motion.span
                      key={`sim-delta-${scoreDelta}`}
                      initial={reducedMotion ? { opacity: 1 } : { opacity: 0, scale: 0.72, y: 4 }}
                      animate={{ opacity: 1, scale: 1, y: 0 }}
                      exit={reducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.75, y: -4 }}
                      transition={
                        reducedMotion
                          ? { duration: 0 }
                          : { type: "spring", stiffness: 460, damping: 24 }
                      }
                      className="tabular-nums rounded-full border border-[#10B981]/30 bg-[#10B981]/15 px-2.5 py-0.5 text-[10px] font-bold text-[#059669] dark:text-[#34D399]"
                    >
                      +{scoreDelta} pts
                    </motion.span>
                  )}
                </AnimatePresence>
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
                <button
                  type="button"
                  aria-pressed={simVmc}
                  onClick={() => {
                    triggerHaptic("tap");
                    setSimVmc((v) => !v);
                  }}
                  className={`rounded-full px-3.5 py-2 text-xs font-semibold transition active:scale-[0.97] ${
                    simVmc
                      ? "bg-[#465568] text-white shadow-[0_6px_16px_rgba(70,85,104,0.22)] dark:bg-white dark:text-[#0F141B] dark:shadow-none"
                      : "border border-[#CBD5E1] bg-[#F9FAFC] text-[#465568] hover:border-[#465568]/45 dark:border-white/[0.12] dark:bg-white/[0.05] dark:text-slate-200 dark:hover:border-white/25"
                  }`}
                >
                  {simVmc ? "✓ " : "+ "}Ventilation VMC
                </button>
              </div>

              {estKwhSavedYear > 0 && (
                <div className="mt-3 grid grid-cols-2 gap-2 rounded-xl border border-[#10B981]/30 bg-[#ECFDF5] px-3 py-2 text-left dark:border-[#10B981]/25 dark:bg-[#10B981]/10">
                  <div>
                    <div className="tabular-nums text-xs font-bold text-[#059669] dark:text-[#34D399]">
                      -{estKwhSavedYear} kWh/an
                    </div>
                    <div className="text-[10px] text-[#475569] dark:text-slate-300">
                      Économie énergie estimée
                    </div>
                  </div>
                  <div>
                    <div className="tabular-nums text-xs font-bold text-[#059669] dark:text-[#34D399]">
                      -{estCo2SavedKg} kg CO₂/an
                    </div>
                    <div className="text-[10px] text-[#475569] dark:text-slate-300">
                      Impact bas-carbone (ODD 13)
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* 3. QR Certificate (Left Column on Desktop, stays cleanly anchored) */}
            <CertificateQR
              scanId={scan.id}
              title={scan.title}
              neighborhood={scan.neighborhood}
              score={score}
              verdict={verdictLabel}
              iotCertification={scan.iotCertification}
            />
          </div>

          {/* RIGHT COLUMN (lg:col-span-7): Profile + Mode Switcher, 3-Col Ambient Strip, Ambient Verdict, Expert Deep-Dive & Nearby */}
          <div className="flex flex-col gap-5 lg:col-span-7">
            {/* Live Health Profile Switcher + Mode Simple / Mode Expert Toggle */}
            <div className="print:hidden rounded-2xl border border-[#CBD5E1] bg-white p-4 shadow-[0_6px_20px_rgba(70,85,104,0.05)] dark:border-white/[0.10] dark:bg-[#171E28]/85 dark:shadow-none">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2">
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

                {/* Mode Simple / Mode Expert Segmented Spring Switcher */}
                <div
                  role="tablist"
                  aria-label="Niveau de détail du rapport"
                  className="inline-flex items-center rounded-full border border-[#CBD5E1] bg-[#F4F4F4] p-0.5 dark:border-white/[0.12] dark:bg-white/[0.06]"
                >
                  {(
                    [
                      { id: "simple", label: "Mode Simple" },
                      { id: "expert", label: "Mode Expert" },
                    ] as const
                  ).map((tab) => {
                    const active = reportMode === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => {
                          if (reportMode !== tab.id) {
                            triggerHaptic("tap");
                            setReportMode(tab.id);
                          }
                        }}
                        className={`relative rounded-full px-3 py-1 text-[11px] font-semibold transition-colors ${
                          active
                            ? "text-white dark:text-[#0F141B]"
                            : "text-[#5D6A7B] hover:text-[#2B3645] dark:text-slate-300 dark:hover:text-white"
                        }`}
                      >
                        {active && (
                          <motion.span
                            layoutId="report-view-mode"
                            transition={
                              reducedMotion
                                ? { duration: 0 }
                                : { type: "spring", stiffness: 420, damping: 32 }
                            }
                            className="absolute inset-0 rounded-full bg-[#465568] shadow-sm dark:bg-white"
                          />
                        )}
                        <span className="relative z-10">{tab.label}</span>
                      </button>
                    );
                  })}
                </div>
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

            {/* 3-Column Ambient Luminous Key Metrics Strip */}
            <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
              {keyMetricsStrip.map((metric) => {
                const Icon = metric.icon;
                return (
                  <div
                    key={metric.key}
                    className={`print-card hp-ambient-card ${getAmbientToneClass(
                      metric.score
                    )} flex flex-col items-center rounded-2xl px-3 py-4 text-center`}
                  >
                    <div
                      className={`flex h-9 w-9 items-center justify-center rounded-full border ${getMetricBadgeTone(
                        metric.score
                      )}`}
                    >
                      <Icon className="h-4 w-4" strokeWidth={2} />
                    </div>
                    <span className="mt-2.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-[#5D6A7B] dark:text-slate-400">
                      {metric.label}
                    </span>
                    <div className="tabular-nums mt-1 text-base font-extrabold leading-tight text-[#2B3645] dark:text-white sm:text-lg">
                      {metric.value}
                    </div>
                    <span className="mt-0.5 max-w-full truncate text-[10px] font-medium text-[#7B8796] dark:text-slate-400">
                      {metric.caption}
                    </span>
                  </div>
                );
              })}
            </div>

            {/* Ambient Luminous Gemini Verdict & Negotiation Card */}
            <div
              className={`print-card hp-ambient-card ${verdictAmbientClass} space-y-4 rounded-2xl p-5`}
            >
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-[#5D6A7B] dark:text-slate-300">
                    Synthèse OMS
                  </div>
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-[#CBD5E1]/80 bg-white/75 px-2.5 py-0.5 text-[10px] font-semibold text-[#465568] dark:border-white/[0.12] dark:bg-white/[0.06] dark:text-slate-200">
                    <span className={`h-1.5 w-1.5 rounded-full ${verdictDot}`} />
                    <span>{verdictLabel}</span>
                  </span>
                </div>
                <p className="mt-2 text-sm leading-relaxed text-[#2B3645] dark:text-slate-100">
                  {displayedMatch.headlineSummary}
                </p>
              </div>

              <div className="border-t border-[#E4E7EC]/90 pt-4 dark:border-white/[0.08]">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-[#5D6A7B] dark:text-slate-300">
                  Négociation loyer (MAD)
                </div>
                <p className="mt-1.5 text-sm leading-relaxed text-[#465568] dark:text-slate-200">
                  {displayedMatch.negotiationTip}
                </p>
              </div>
            </div>

            {/* Mode Expert Deep-Dive Suite (Smooth AnimatePresence + layout transition) */}
            <AnimatePresence initial={false} mode="popLayout">
              {reportMode === "expert" && (
                <motion.div
                  key="report-expert-suite"
                  layout="position"
                  initial={reducedMotion ? { opacity: 1 } : { opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -10 }}
                  transition={
                    reducedMotion
                      ? { duration: 0 }
                      : { duration: 0.28, ease: [0.22, 1, 0.36, 1] }
                  }
                  className="flex flex-col gap-5"
                >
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

            {/* Compact Precision Telemetry Strip (Air Quality AQI/PM2.5, Seasonal Sun, Quiet Floor L90) */}
            {(scan.solar.airQuality ||
              typeof scan.solar.sunHoursSummer === "number" ||
              typeof effAcoustic.l90Db === "number") && (
              <div className="flex flex-wrap gap-1.5">
                {scan.solar.airQuality && (
                  <span
                    title={`NO₂ : ${scan.solar.airQuality.no2} µg/m³`}
                    className="tabular-nums inline-flex items-center gap-1.5 rounded-full border border-[#CBD5E1] bg-white px-3 py-1 text-[11px] font-medium text-[#465568] shadow-[0_2px_10px_rgba(70,85,104,0.05)] dark:border-white/[0.12] dark:bg-[#171E28]/85 dark:text-slate-200 dark:shadow-none"
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        scan.solar.airQuality.grade === "Bon"
                          ? "bg-[#10B981]"
                          : scan.solar.airQuality.grade === "Moyen"
                          ? "bg-[#F59E0B]"
                          : scan.solar.airQuality.grade === "Dégradé"
                          ? "bg-orange-500"
                          : "bg-[#EF4444]"
                      }`}
                    />
                    <span>
                      Qualité de l&apos;air : AQI {scan.solar.airQuality.euAqi} (
                      {scan.solar.airQuality.grade}) · PM2.5 {scan.solar.airQuality.pm25} µg/m³
                    </span>
                  </span>
                )}
                {typeof scan.solar.sunHoursSummer === "number" && (
                  <span className="tabular-nums inline-flex items-center gap-1.5 rounded-full border border-[#CBD5E1] bg-white px-3 py-1 text-[11px] font-medium text-[#465568] shadow-[0_2px_10px_rgba(70,85,104,0.05)] dark:border-white/[0.12] dark:bg-[#171E28]/85 dark:text-slate-200 dark:shadow-none">
                    <Sun className="h-3 w-3 text-amber-500 dark:text-amber-300" strokeWidth={2} />
                    <span>
                      Soleil : {scan.solar.sunHoursWinter}h/j hiver · {scan.solar.sunHoursSummer}h/j
                      été
                      {typeof scan.solar.sunshineRatioPct === "number"
                        ? ` (${scan.solar.sunshineRatioPct}%)`
                        : ""}
                    </span>
                  </span>
                )}
                {typeof effAcoustic.l90Db === "number" && (
                  <span className="tabular-nums inline-flex items-center gap-1.5 rounded-full border border-[#CBD5E1] bg-white px-3 py-1 text-[11px] font-medium text-[#465568] shadow-[0_2px_10px_rgba(70,85,104,0.05)] dark:border-white/[0.12] dark:bg-[#171E28]/85 dark:text-slate-200 dark:shadow-none">
                    <Volume2 className="h-3 w-3 text-[#465568] dark:text-slate-300" strokeWidth={2} />
                    <span>
                      Fond L90 : {effAcoustic.l90Db} dBA · RT60 {effAcoustic.echoMs} ms
                    </span>
                  </span>
                )}
              </div>
            )}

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

              {/* Physical Calibration & Psychrometric Context Chips */}
              {(scan.wall.weatherBaseline7d ||
                scan.wall.buildingPhysics ||
                typeof scan.wall.dewPointMarginC === "number" ||
                typeof scan.wall.indoorDewPointC === "number") && (
                <div className="flex flex-wrap gap-1.5">
                  {typeof scan.wall.dewPointMarginC === "number" && (
                    <span
                      className={`tabular-nums inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold ${
                        scan.wall.condensationRisk === "eleve"
                          ? "border-[#EF4444]/30 bg-[#EF4444]/10 text-[#DC2626] dark:border-[#EF4444]/30 dark:bg-[#EF4444]/15 dark:text-[#F87171]"
                          : scan.wall.condensationRisk === "modere"
                          ? "border-[#F59E0B]/35 bg-[#F59E0B]/10 text-[#B45309] dark:border-[#F59E0B]/30 dark:bg-[#F59E0B]/15 dark:text-[#FBBF24]"
                          : "border-[#10B981]/30 bg-[#10B981]/10 text-[#059669] dark:border-[#10B981]/30 dark:bg-[#10B981]/15 dark:text-[#34D399]"
                      }`}
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          scan.wall.condensationRisk === "eleve"
                            ? "bg-[#EF4444]"
                            : scan.wall.condensationRisk === "modere"
                            ? "bg-[#F59E0B]"
                            : "bg-[#10B981]"
                        }`}
                      />
                      <span>
                        Marge condensation :{" "}
                        {scan.wall.dewPointMarginC >= 0
                          ? `+${scan.wall.dewPointMarginC}`
                          : scan.wall.dewPointMarginC}
                        °C · Risque{" "}
                        {scan.wall.condensationRisk === "eleve"
                          ? "élevé"
                          : scan.wall.condensationRisk === "modere"
                          ? "modéré"
                          : "faible"}
                      </span>
                    </span>
                  )}
                  {typeof scan.wall.indoorDewPointC === "number" && (
                    <span className="tabular-nums inline-flex items-center gap-1.5 rounded-full border border-[#CBD5E1] bg-[#F9FAFC] px-2.5 py-1 text-[11px] font-medium text-[#465568] dark:border-white/[0.12] dark:bg-white/[0.05] dark:text-slate-200">
                      <Droplets className="h-3 w-3 text-[#465568] dark:text-slate-300" strokeWidth={2} />
                      <span>Point de rosée intérieur : {scan.wall.indoorDewPointC}°C</span>
                    </span>
                  )}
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
            <div className="overflow-hidden rounded-2xl border border-[#CBD5E1] bg-white shadow-[0_6px_20px_rgba(70,85,104,0.05)] backdrop-blur-xl dark:border-white/[0.10] dark:bg-[#171E28]/80 dark:shadow-none">
              <button
                type="button"
                onClick={() => {
                  triggerHaptic("tap");
                  setAlertsOpen((v) => !v);
                }}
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

              <AnimatePresence initial={false}>
                {alertsOpen && (
                  <motion.div
                    key="oms-alerts-body"
                    initial={reducedMotion ? { opacity: 1 } : { opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: "auto" }}
                    exit={reducedMotion ? { opacity: 0 } : { opacity: 0, height: 0 }}
                    transition={
                      reducedMotion
                        ? { duration: 0 }
                        : { duration: 0.24, ease: [0.22, 1, 0.36, 1] }
                    }
                    className="overflow-hidden"
                  >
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
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Analyse du quartier & Conseils Bento Card */}
            <motion.div
              layout="position"
              transition={layoutTransition}
              className="print-card space-y-4 rounded-2xl border border-[#CBD5E1] bg-white p-5 shadow-[0_8px_24px_rgba(70,85,104,0.06)] dark:border-white/[0.10] dark:bg-[#171E28]/85 dark:shadow-none"
            >
              {/* Header: Title + Neighborhood + Score Pill + Radius + Refresh */}
              <div className="flex flex-wrap items-start justify-between gap-2.5">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-sm font-semibold text-[#2B3645] dark:text-white">
                    <Compass className="h-4 w-4 shrink-0 text-[#10B981]" strokeWidth={2} />
                    <span>Analyse du quartier &amp; Conseils</span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-[#5D6A7B] dark:text-slate-400">
                    <span className="font-medium text-[#465568] dark:text-slate-200">
                      {scan.neighborhood}
                    </span>
                    {insights && (
                      <>
                        <span>·</span>
                        <span className="tabular-nums">
                          Rayon {formatRadiusLabel(insights.searchRadiusM)}
                        </span>
                      </>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {insights?.live && (
                    <span
                      className={`tabular-nums inline-flex items-center rounded-full border px-2.5 py-1 text-[11px] font-semibold ${neighborhoodScoreClass}`}
                    >
                      Score quartier {insights.coverageScore}/100
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={handleManualNeighborhoodRefresh}
                    disabled={refreshingNeighborhood}
                    aria-label="Actualiser les lieux réels du quartier"
                    className="print:hidden inline-flex items-center gap-1.5 rounded-full border border-[#CBD5E1] bg-[#F9FAFC] px-2.5 py-1 text-[11px] font-medium text-[#465568] transition hover:border-[#465568]/45 hover:bg-white active:scale-[0.97] disabled:opacity-60 dark:border-white/[0.12] dark:bg-white/[0.05] dark:text-slate-200 dark:hover:border-white/25"
                  >
                    <RefreshCw
                      className={`h-3 w-3 ${refreshingNeighborhood ? "animate-spin" : ""}`}
                      strokeWidth={2}
                    />
                    <span>{refreshingNeighborhood ? "Analyse..." : "Actualiser"}</span>
                  </button>
                </div>
              </div>

              {/* Loading / Empty / Offline States vs Live Insights */}
              {!insights && refreshingNeighborhood ? (
                <div className="flex items-center gap-2.5 rounded-xl border border-[#E4E7EC] bg-[#F9FAFC] px-3.5 py-3 text-xs text-[#5D6A7B] dark:border-white/[0.08] dark:bg-white/[0.03] dark:text-slate-300">
                  <RefreshCw className="h-3.5 w-3.5 shrink-0 animate-spin text-[#10B981]" />
                  <span>
                    Recherche en direct des lieux réels OpenStreetMap autour de ce logement...
                  </span>
                </div>
              ) : !insights || !insights.live ? (
                <div className="space-y-3 rounded-xl border border-[#F59E0B]/30 bg-[#F59E0B]/[0.06] p-3.5 dark:border-[#F59E0B]/25 dark:bg-[#F59E0B]/[0.08]">
                  <div className="flex items-start gap-2 text-xs text-[#92400E] dark:text-[#FCD34D]">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={2} />
                    <span>
                      {insights?.weaknesses[0] ||
                        "Aucune analyse OpenStreetMap en direct n'a encore été chargée pour ce scan."}
                    </span>
                  </div>
                  <p className="text-[11px] leading-relaxed text-[#5D6A7B] dark:text-slate-300">
                    {insights?.advice[0] ||
                      "Cliquez ci-dessous pour interroger les vrais lieux autour de ces coordonnées GPS (pharmacies, écoles, transports, commerces, parcs, cliniques)."}
                  </p>
                  <button
                    type="button"
                    onClick={handleManualNeighborhoodRefresh}
                    disabled={refreshingNeighborhood}
                    className="print:hidden inline-flex h-9 items-center justify-center gap-1.5 rounded-full bg-[#465568] px-4 text-xs font-semibold text-white transition hover:bg-[#374454] active:scale-[0.98] disabled:opacity-60 dark:bg-white dark:text-[#0F141B] dark:hover:bg-white/90"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${refreshingNeighborhood ? "animate-spin" : ""}`}
                      strokeWidth={2}
                    />
                    <span>
                      {refreshingNeighborhood
                        ? "Interrogation en cours..."
                        : "Actualiser les lieux réels"}
                    </span>
                  </button>
                </div>
              ) : (
                <>
                  {/* 1. Compact 6-Category Coverage Chips */}
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                    {CORE_NEIGHBORHOOD_CATEGORIES.map((cat) => {
                      const CatIcon = cat.icon;
                      const cov = coverageByType.get(cat.type);
                      const found = Boolean(cov && cov.count > 0 && cov.nearestDistanceM !== undefined);

                      return (
                        <div
                          key={cat.type}
                          className={`rounded-xl border px-3 py-2.5 transition-colors ${
                            found
                              ? "border-[#10B981]/25 bg-[#10B981]/[0.06] dark:border-[#10B981]/25 dark:bg-[#10B981]/[0.08]"
                              : "border-[#E4E7EC] bg-[#F9FAFC] dark:border-white/[0.08] dark:bg-white/[0.03]"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1.5">
                            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#2B3645] dark:text-white">
                              <CatIcon
                                className={`h-3.5 w-3.5 shrink-0 ${
                                  found
                                    ? "text-[#059669] dark:text-[#34D399]"
                                    : "text-[#7B8796] dark:text-slate-400"
                                }`}
                                strokeWidth={1.85}
                              />
                              <span className="truncate">{cat.label}</span>
                            </span>
                            {found && (
                              <CheckCircle2
                                className="h-3.5 w-3.5 shrink-0 text-[#10B981]"
                                strokeWidth={2.1}
                              />
                            )}
                          </div>

                          <div className="mt-1.5 flex items-center justify-between gap-1">
                            {found && cov?.nearestDistanceM !== undefined ? (
                              <>
                                <span className="tabular-nums text-[11px] font-semibold text-[#059669] dark:text-[#34D399]">
                                  {formatDistanceShort(cov.nearestDistanceM)}
                                </span>
                                <span className="tabular-nums text-[10px] text-[#5D6A7B] dark:text-slate-400">
                                  {cov.count} {cov.count > 1 ? "lieux" : "lieu"}
                                </span>
                              </>
                            ) : (
                              <span className="rounded-full bg-[#E4E7EC]/80 px-2 py-0.5 text-[10px] font-medium text-[#7B8796] dark:bg-white/[0.07] dark:text-slate-400">
                                Non détecté
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* 2. Points forts (Ce qui est disponible) */}
                  <div className="space-y-2">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-[#059669] dark:text-[#34D399]">
                      Points forts (Ce qui est disponible)
                    </div>
                    {insights.strengths.length > 0 ? (
                      <div className="space-y-1.5">
                        {insights.strengths.map((item) => (
                          <div
                            key={item}
                            className="flex items-start gap-2 rounded-xl border border-[#10B981]/20 bg-[#10B981]/[0.06] px-3 py-2 text-xs leading-relaxed text-[#2B3645] dark:border-[#10B981]/20 dark:bg-[#10B981]/[0.08] dark:text-slate-100"
                          >
                            <CheckCircle2
                              className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#10B981]"
                              strokeWidth={2}
                            />
                            <span>{item}</span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="rounded-xl border border-[#E4E7EC] bg-[#F9FAFC] px-3 py-2 text-xs text-[#5D6A7B] dark:border-white/[0.08] dark:bg-white/[0.03] dark:text-slate-400">
                        Aucun équipement essentiel nommé n&apos;est cartographié dans ce rayon.
                      </p>
                    )}
                  </div>

                  {/* 3. Points faibles / Manques détectés */}
                  <div className="space-y-2">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-[#B45309] dark:text-[#FBBF24]">
                      Points faibles / Manques détectés
                    </div>
                    {insights.weaknesses.length > 0 ? (
                      <div className="space-y-1.5">
                        {insights.weaknesses.map((item) => (
                          <div
                            key={item}
                            className="flex items-start gap-2 rounded-xl border border-[#F59E0B]/30 bg-[#F59E0B]/[0.07] px-3 py-2 text-xs leading-relaxed text-[#2B3645] dark:border-[#F59E0B]/25 dark:bg-[#F59E0B]/[0.09] dark:text-slate-100"
                          >
                            <AlertTriangle
                              className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#D97706] dark:text-[#FBBF24]"
                              strokeWidth={2}
                            />
                            <span>{item}</span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="flex items-start gap-2 rounded-xl border border-[#10B981]/20 bg-[#10B981]/[0.05] px-3 py-2 text-xs text-[#059669] dark:border-[#10B981]/20 dark:bg-[#10B981]/[0.07] dark:text-[#34D399]">
                        <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={2} />
                        <span>
                          Aucun manque majeur détecté : les 6 catégories essentielles sont couvertes
                          dans ce rayon.
                        </span>
                      </div>
                    )}
                  </div>

                  {/* 4. Conseils HomeInspector (Tailored to Missing Amenities & Active Health Profile) */}
                  {combinedNeighborhoodAdvice.length > 0 && (
                    <div className="rounded-xl border border-[#465568]/20 bg-[#465568]/[0.06] p-3.5 dark:border-white/[0.12] dark:bg-white/[0.05]">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#2B3645] dark:text-white">
                          <Lightbulb
                            className="h-3.5 w-3.5 text-[#465568] dark:text-[#34D399]"
                            strokeWidth={2}
                          />
                          <span>Conseils HomeInspector</span>
                        </div>
                        {activeProfileMeta && (
                          <span className="rounded-full border border-[#465568]/20 bg-white/80 px-2 py-0.5 text-[10px] font-medium text-[#465568] dark:border-white/[0.12] dark:bg-white/[0.08] dark:text-slate-200">
                            {activeProfileMeta.label}
                          </span>
                        )}
                      </div>
                      <ul className="mt-2 space-y-1.5">
                        {combinedNeighborhoodAdvice.map((tip) => (
                          <li
                            key={tip}
                            className="flex items-start gap-2 text-xs leading-relaxed text-[#465568] dark:text-slate-200"
                          >
                            <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#465568] dark:bg-[#34D399]" />
                            <span>{tip}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </>
              )}
            </motion.div>

            {/* Interactive Nearby Amenities Arc Carousel */}
            <motion.div layout="position" transition={layoutTransition}>
              <NearbyArcCarousel
                amenities={scan.amenities}
                propertyLat={scan.lat}
                propertyLng={scan.lng}
                neighborhood={scan.neighborhood}
                onRefreshAmenities={handleManualNeighborhoodRefresh}
                refreshingAmenities={refreshingNeighborhood}
              />
            </motion.div>

            {/* Bottom Primary / Secondary Actions */}
            <motion.div
              layout="position"
              transition={layoutTransition}
              className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 print:hidden"
            >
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
            </motion.div>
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
