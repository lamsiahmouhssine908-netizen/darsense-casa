"use client";

import { useState, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { motion, useReducedMotion } from "framer-motion";
import {
  Cloud,
  Map,
  MoreHorizontal,
  Mic,
  Square,
  Loader2,
  X,
  ArrowRight,
  ArrowUpRight,
  Zap,
  Check,
  SlidersHorizontal,
  Droplets,
  Volume2,
  Sun,
} from "lucide-react";
import { HEALTH_PROFILES, HealthProfileId, WallAnalysis } from "@/lib/types";
import { getSavedProfile, saveProfile, saveScanAsync } from "@/lib/storage";
import { triggerHaptic } from "@/lib/haptics";
import HomeInspectorLogo from "@/components/HomeInspectorLogo";
import ThemeToggle from "@/components/ThemeToggle";
import AiOrb from "@/components/AiOrb";

export default function HomePage() {
  const router = useRouter();
  const reducedMotion = Boolean(useReducedMotion());
  const [selected, setSelected] = useState<HealthProfileId>("standard");
  const [customNote, setCustomNote] = useState("");
  const [aiTags, setAiTags] = useState<string[]>([]);
  const [voiceEngine, setVoiceEngine] = useState<"gemini" | "oms-fallback" | null>(null);
  const [recording, setRecording] = useState(false);
  const [parsingAudio, setParsingAudio] = useState(false);
  const [profileSheetOpen, setProfileSheetOpen] = useState(false);
  const [runningDemo, setRunningDemo] = useState(false);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  useEffect(() => {
    const saved = getSavedProfile();
    setSelected(saved.profile);
    setCustomNote(saved.customNote);
  }, []);

  const parseTextProfile = async (txt: string) => {
    if (!txt.trim()) return;
    setParsingAudio(true);
    try {
      const res = await fetch("/api/parse-profile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: txt.trim() }),
      });
      const data = await res.json();
      if (data.profile) setSelected(data.profile);
      if (data.transcript) setCustomNote(data.transcript);
      if (Array.isArray(data.tags)) setAiTags(data.tags);
      if (data.engine) setVoiceEngine(data.engine);
    } finally {
      setParsingAudio(false);
    }
  };

  const toggleVoiceRecording = async () => {
    if (recording && recorderRef.current) {
      recorderRef.current.stop();
      setRecording(false);
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = MediaRecorder.isTypeSupported("audio/webm")
        ? "audio/webm"
        : MediaRecorder.isTypeSupported("audio/mp4")
        ? "audio/mp4"
        : "";
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      chunksRef.current = [];
      recorderRef.current = recorder;

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || "audio/webm" });
        setParsingAudio(true);

        const reader = new FileReader();
        reader.onloadend = async () => {
          const base64 = (reader.result as string).split(",")[1];
          try {
            const res = await fetch("/api/parse-profile", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ audioBase64: base64, mimeType: blob.type }),
            });
            const data = await res.json();
            if (data.profile) setSelected(data.profile);
            if (data.transcript) setCustomNote(data.transcript);
            if (Array.isArray(data.tags)) setAiTags(data.tags);
            if (data.engine) setVoiceEngine(data.engine);
          } finally {
            setParsingAudio(false);
          }
        };
        reader.readAsDataURL(blob);
      };

      recorder.start();
      setRecording(true);
    } catch {
      const fallbackText = "عندي الضيقة وما كنحملش الرطوبة والصداع";
      setCustomNote(fallbackText);
      setSelected("asthma");
      await parseTextProfile(fallbackText);
    }
  };

  const handleStartScan = () => {
    saveProfile(selected, customNote.trim());
    router.push("/scan");
  };

  const handleSaveSheet = () => {
    saveProfile(selected, customNote.trim());
    setProfileSheetOpen(false);
  };

  const runQuickDemo = async () => {
    if (runningDemo) return;
    setRunningDemo(true);
    try {
      saveProfile(selected, customNote.trim());
      const targetCoords = { lat: 33.5952, lng: -7.6428 };
      const solar = {
        azimuth: 20,
        orientation: "Nord / Nord-Ouest",
        sunHoursWinter: 1.8,
        windKmh: 24,
        outdoorHumidity: 81,
        solarScore: 36,
      };
      const acoustic = {
        ambientDb: 64,
        peakDb: 79,
        echoMs: 390,
        isolationGrade: "Faible" as const,
        acousticScore: 41,
      };
      const wall: WallAnalysis = {
        humidityRisk: 76,
        humidityRange: [72, 79],
        confidenceScore: 89,
        moldDetected: true,
        fissuresDetected: false,
        cracksDetected: false,
        coverageDeg: 270,
        framesAnalyzed: 3,
        engine: "gemini",
        visualSummary:
          "Cloques de peinture, salpêtre en bas de mur RDC et début de moisissure sombre dans l'angle supérieur (humidité calibrée 72–79%).",
        wallScore: 31,
        buildingPhysics: { floor: "rdc", ventilation: "mono" },
        weatherBaseline7d: {
          avgHumidity7d: 79,
          avgDewPoint7d: 15.4,
          avgTemp7d: 18.6,
          maxHumidity7d: 89,
        },
        hotspotFindings: [
          {
            zone: "ceiling_corner",
            status: "high_risk",
            note: "Condensation marquée et taches sombres en jonction plafond / mur extérieur Nord.",
          },
          {
            zone: "window_frame",
            status: "warning",
            note: "Cloques de peinture sous l'allège de fenêtre indiquant une infiltration pluviale.",
          },
          {
            zone: "baseboard",
            status: "high_risk",
            note: "Efflorescences de salpêtre et humidité ascendante au ras de la plinthe (RDC).",
          },
        ],
      };
      const network = {
        pingMs: 42,
        downloadMbps: 31.5,
        effectiveType: "4G+",
        networkScore: 81,
      };

      const neighRes = await fetch("/api/neighborhood", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(targetCoords),
      })
        .then((r) => (r.ok ? r.json() : { amenities: [], live: false }))
        .catch(() => ({ amenities: [], live: false }));

      const healthRes = await fetch("/api/health-match", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          solar,
          acoustic,
          wall,
          network,
          amenities: neighRes.amenities || [],
          neighborhoodInsights: neighRes.neighborhoodInsights,
          profile: selected,
          customNote: customNote.trim(),
        }),
      }).then((r) => r.json());

      const id = `scan-${Date.now()}`;
      await saveScanAsync({
        id,
        title: "Appartement Visité Live — Quartier Bourgogne",
        neighborhood: "Bourgogne, Casablanca",
        lat: targetCoords.lat,
        lng: targetCoords.lng,
        createdAt: new Date().toISOString(),
        profile: selected,
        customNote: customNote.trim(),
        solar,
        acoustic,
        wall,
        network,
        amenities: neighRes.amenities || [],
        neighborhoodInsights: neighRes.neighborhoodInsights,
        healthMatch: healthRes,
      });

      router.push(`/report?id=${id}`);
    } catch {
      setRunningDemo(false);
    }
  };

  const hasCustomProfile = selected !== "standard" || customNote.trim().length > 0;
  const activeProfileShort =
    selected === "asthma"
      ? "Asthme"
      : selected === "rheumatism"
      ? "Rhumatisme"
      : selected === "telework"
      ? "Télétravail"
      : customNote.trim().length > 0
      ? "Personnalisé"
      : "Standard";

  const containerVariants = {
    hidden: {},
    show: {
      transition: {
        staggerChildren: reducedMotion ? 0 : 0.065,
        delayChildren: reducedMotion ? 0 : 0.03,
      },
    },
  };

  const itemVariants = {
    hidden: reducedMotion ? { opacity: 1, y: 0, scale: 1 } : { opacity: 0, y: 12, scale: 0.985 },
    show: {
      opacity: 1,
      y: 0,
      scale: 1,
      transition: reducedMotion
        ? { duration: 0 }
        : { duration: 0.38, ease: [0.22, 1, 0.36, 1] as [number, number, number, number] },
    },
  };

  return (
    <div className="relative min-h-[100dvh] w-full overflow-x-hidden bg-[#F4F4F4] text-[#2B3645] transition-colors dark:bg-[#0F141B] dark:text-white sm:flex sm:items-center sm:justify-center sm:px-6 sm:py-10">
      {/* Desktop ambient blurred backdrop */}
      <div className="pointer-events-none fixed inset-0 hidden sm:block">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/hero-casa.jpg"
          alt=""
          aria-hidden="true"
          className="h-full w-full scale-110 object-cover opacity-15 blur-3xl dark:opacity-25"
        />
        <div className="absolute inset-0 bg-[#F4F4F4]/85 dark:bg-[#0F141B]/82" />
      </div>

      {/* Main Mobile-First Vertical Canvas (Edge-to-edge on mobile, sleek showcase on desktop) */}
      <div className="relative mx-auto flex min-h-[100dvh] w-full flex-col overflow-hidden bg-[#F4F4F4] dark:bg-[#0F141B] sm:min-h-[820px] sm:max-w-[420px] sm:rounded-[38px] sm:border sm:border-[#CBD5E1] sm:shadow-[0_28px_80px_rgba(43,54,69,0.16)] dark:sm:border-white/[0.12] dark:sm:shadow-[0_30px_100px_rgba(0,0,0,0.75)]">
        {/* Subtle Architectural Grid Backdrop behind Hero */}
        <div aria-hidden="true" className="hp-grid-bg pointer-events-none absolute inset-0 z-[1]" />

        {/* 1. Full-bleed Hero Photograph (Upper ~58%) */}
        <div className="pointer-events-none absolute inset-x-0 top-0 h-[450px] overflow-hidden">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/hero-casa.jpg"
            alt="Clé d'appartement face à un immeuble ensoleillé à Casablanca"
            loading="eager"
            decoding="async"
            className="h-full w-full object-cover object-center"
          />
          {/* Progressive optical blur over lower hero portion */}
          <div className="hero-progressive-blur absolute inset-x-0 bottom-0 h-[220px]" />
          {/* Theme-aware seamless vertical scrim */}
          <div className="absolute inset-0 bg-gradient-to-b from-[#0F141B]/18 via-[#F4F4F4]/45 via-[54%] to-[#F4F4F4] dark:from-black/20 dark:via-[#0F141B]/35 dark:via-[54%] dark:to-[#0F141B]" />
        </div>

        {/* 2. Top Floating Bar (Map + Theme Toggle + Quick Demo) */}
        <header className="relative z-20 flex items-center justify-between px-5 pt-5">
          <Link
            href="/explore"
            aria-label="Explorer la carte Casablanca"
            className="flex h-11 w-11 items-center justify-center rounded-full border border-white/25 bg-[#0F141B]/45 text-white backdrop-blur-xl transition hover:bg-[#0F141B]/65 active:scale-95"
          >
            <Map className="h-[18px] w-[18px]" strokeWidth={1.75} />
          </Link>

          <Link
            href="/cloud-ops"
            aria-label="Console Huawei Cloud & AI Agent"
            className="inline-flex h-10 items-center gap-1.5 rounded-full border border-white/25 bg-[#0F141B]/55 px-3.5 text-[11px] font-semibold text-white backdrop-blur-xl transition hover:bg-[#0F141B]/75 active:scale-95"
          >
            <Cloud className="h-3.5 w-3.5 text-[#34D399]" strokeWidth={2} />
            <span>Huawei Cloud AI</span>
          </Link>

          <div className="flex items-center gap-2">
            <ThemeToggle tone="overlay" />
            <button
              type="button"
              onClick={runQuickDemo}
              disabled={runningDemo}
              aria-label="Lancer la démo rapide"
              title="Démo Rapide"
              className="flex h-11 w-11 items-center justify-center rounded-full border border-white/25 bg-[#0F141B]/45 text-white backdrop-blur-xl transition hover:bg-[#0F141B]/65 active:scale-95 disabled:opacity-60"
            >
              {runningDemo ? (
                <Loader2 className="h-[18px] w-[18px] animate-spin" strokeWidth={1.75} />
              ) : (
                <MoreHorizontal className="h-[18px] w-[18px]" strokeWidth={1.75} />
              )}
            </button>
          </div>
        </header>

        {/* Main Content Stack over the blur transition */}
        <motion.div
          variants={containerVariants}
          initial="hidden"
          animate="show"
          className="relative z-10 flex flex-col gap-4 px-5 pb-32 pt-[148px] sm:pb-32"
        >
          {/* 3. Centered Official HomeInspector Brand Lockup & Highlighted Hero Headline */}
          <motion.div variants={itemVariants} className="flex flex-col items-center text-center">
            <h1 className="sr-only">HomeInspector — Vérifiez la santé du logement avant de signer</h1>
            <HomeInspectorLogo
              variant="lockup"
              priority
              className="h-8 w-auto max-w-[264px] drop-shadow-[0_2px_14px_rgba(244,244,244,0.85)] dark:drop-shadow-[0_2px_18px_rgba(0,0,0,0.45)] sm:h-9"
            />
            <p className="mt-3 max-w-[310px] text-[15px] font-semibold leading-snug tracking-[-0.015em] text-[#2B3645] dark:text-white">
              Inspectez chaque logement{" "}
              <span className="inline-block rounded-lg bg-[#10B981]/14 px-2 py-0.5 text-[#059669] ring-1 ring-[#10B981]/25 dark:bg-[#10B981]/18 dark:text-[#34D399] dark:ring-[#10B981]/30">
                avant de signer
              </span>
            </p>
          </motion.div>

          {/* 3b. Floating Tilted Telemetry Preview Pills */}
          <motion.div
            variants={itemVariants}
            className="flex flex-wrap items-center justify-center gap-2 py-0.5"
          >
            {[
              {
                label: "Humidité 48%",
                icon: Droplets,
                iconClass: "text-[#10B981]",
                tilt: -2.2,
                delay: 0.08,
              },
              {
                label: "Calme 38 dBA",
                icon: Volume2,
                iconClass: "text-[#465568] dark:text-sky-300",
                tilt: 1.4,
                delay: 0.14,
              },
              {
                label: "Soleil 6.1h",
                icon: Sun,
                iconClass: "text-amber-500 dark:text-amber-300",
                tilt: -1.6,
                delay: 0.2,
              },
            ].map((pill) => {
              const PillIcon = pill.icon;
              return (
                <motion.span
                  key={pill.label}
                  initial={
                    reducedMotion
                      ? false
                      : { opacity: 0, y: 10, scale: 0.9, rotate: pill.tilt * 1.4 }
                  }
                  animate={{
                    opacity: 1,
                    y: 0,
                    scale: 1,
                    rotate: reducedMotion ? 0 : pill.tilt,
                  }}
                  whileHover={
                    reducedMotion
                      ? undefined
                      : { y: -3, rotate: 0, scale: 1.04 }
                  }
                  transition={
                    reducedMotion
                      ? { duration: 0 }
                      : {
                          type: "spring",
                          stiffness: 360,
                          damping: 22,
                          delay: pill.delay,
                        }
                  }
                  className="hp-glass tabular-nums inline-flex cursor-default items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-semibold text-[#2B3645] shadow-[0_8px_20px_rgba(70,85,104,0.09)] dark:text-slate-100 dark:shadow-[0_8px_20px_rgba(0,0,0,0.4)]"
                >
                  <PillIcon className={`h-3 w-3 shrink-0 ${pill.iconClass}`} strokeWidth={2.2} />
                  <span>{pill.label}</span>
                </motion.span>
              );
            })}
          </motion.div>

          {/* 4. Live Active Health Profile Chip + Tactile Primary Action Row */}
          <motion.div variants={itemVariants} className="flex flex-col gap-2.5">
            <div className="flex justify-center">
              <button
                type="button"
                onClick={() => setProfileSheetOpen(true)}
                aria-label="Personnaliser le profil santé"
                className="hp-glass inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-medium text-[#465568] transition hover:border-[#465568]/40 active:scale-[0.98] dark:text-slate-200 dark:hover:border-white/25"
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    hasCustomProfile ? "bg-[#10B981]" : "bg-[#7B8796] dark:bg-white/45"
                  }`}
                />
                <span>
                  {hasCustomProfile
                    ? `Profil actif : ${activeProfileShort}`
                    : "Standard — Personnaliser"}
                </span>
                <SlidersHorizontal
                  className="h-3 w-3 text-[#7B8796] dark:text-white/50"
                  strokeWidth={2}
                />
              </button>
            </div>

            <div className="flex items-center gap-3">
              <motion.button
                type="button"
                onClick={() => {
                  triggerHaptic("tap");
                  handleStartScan();
                }}
                whileHover={reducedMotion ? undefined : { scale: 1.015 }}
                whileTap={reducedMotion ? undefined : { scale: 0.975 }}
                transition={
                  reducedMotion
                    ? { duration: 0 }
                    : { type: "spring", stiffness: 440, damping: 24 }
                }
                className="group flex h-[54px] flex-1 items-center justify-between rounded-full bg-[#465568] pl-6 pr-2 text-[15px] font-semibold tracking-[-0.01em] text-white shadow-[0_14px_32px_rgba(70,85,104,0.32)] transition-colors hover:bg-[#374454] dark:bg-white dark:text-[#0F141B] dark:shadow-[0_14px_32px_rgba(0,0,0,0.48)] dark:hover:bg-white/95"
              >
                <span className="w-9 shrink-0" aria-hidden="true" />
                <span>Lancer un scan</span>
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/16 text-white transition-colors group-hover:bg-white/24 dark:bg-[#0F141B]/10 dark:text-[#0F141B] dark:group-hover:bg-[#0F141B]/16">
                  <ArrowRight
                    className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5"
                    strokeWidth={2.2}
                  />
                </span>
              </motion.button>

              <motion.button
                type="button"
                onClick={() => {
                  triggerHaptic("tap");
                  setProfileSheetOpen(true);
                }}
                whileHover={reducedMotion ? undefined : { scale: 1.04 }}
                whileTap={reducedMotion ? undefined : { scale: 0.94 }}
                transition={
                  reducedMotion
                    ? { duration: 0 }
                    : { type: "spring", stiffness: 440, damping: 24 }
                }
                aria-label="Profil santé vocal Gemini"
                className="relative flex h-[54px] w-[54px] shrink-0 items-center justify-center rounded-full border border-[#CBD5E1] bg-white/90 text-[#465568] shadow-[0_6px_20px_rgba(70,85,104,0.1)] backdrop-blur-xl transition-colors hover:bg-white dark:border-white/[0.14] dark:bg-white/[0.08] dark:text-white dark:shadow-none dark:hover:bg-white/[0.14]"
              >
                <Mic className="h-[19px] w-[19px]" strokeWidth={1.75} />
                {hasCustomProfile && (
                  <span className="absolute right-3 top-3 h-2 w-2 rounded-full bg-[#10B981] ring-2 ring-white dark:ring-[#0F141B]" />
                )}
              </motion.button>
            </div>
          </motion.div>

          {/* 5. 3-Column Minimal Metric Row */}
          <motion.div variants={itemVariants} className="grid grid-cols-3 pt-1 text-center">
            <div>
              <div className="tabular-nums text-[22px] font-semibold leading-tight tracking-tight text-[#465568] dark:text-white">
                4
              </div>
              <div className="mt-0.5 text-xs text-[#5D6A7B] dark:text-white/50">Capteurs</div>
            </div>
            <div>
              <div className="tabular-nums text-[22px] font-semibold leading-tight tracking-tight text-[#465568] dark:text-white">
                360°
              </div>
              <div className="mt-0.5 text-xs text-[#5D6A7B] dark:text-white/50">Scan IA</div>
            </div>
            <div>
              <div className="text-[22px] font-semibold leading-tight tracking-tight text-[#465568] dark:text-white">
                OMS
              </div>
              <div className="mt-0.5 text-xs text-[#5D6A7B] dark:text-white/50">Normes</div>
            </div>
          </motion.div>

          {/* 6. Single Minimal Bio Card */}
          <motion.div variants={itemVariants} className="hp-glass rounded-2xl px-4 py-3.5">
            <p className="text-[13px] leading-relaxed text-[#465568] dark:text-slate-200">
              Analysez l&apos;ensoleillement, le bruit, l&apos;humidité 360° et le réseau avant de louer à Casablanca.
            </p>
          </motion.div>

          {/* 7. Bottom 2-Column Visual Action Cards */}
          <motion.div variants={itemVariants} className="grid grid-cols-2 gap-3">
            <Link
              href="/explore"
              className="group relative flex h-[88px] flex-col justify-between overflow-hidden rounded-2xl border border-[#CBD5E1] bg-white p-3.5 shadow-[0_8px_24px_rgba(70,85,104,0.07)] transition hover:border-[#465568]/45 active:scale-[0.98] dark:border-white/[0.12] dark:bg-gradient-to-br dark:from-[#1D2634] dark:via-[#171E28] dark:to-[#111720] dark:shadow-none dark:hover:border-white/25"
            >
              <div className="flex items-center justify-between text-[#465568] dark:text-slate-300">
                <Map className="h-[18px] w-[18px]" strokeWidth={1.75} />
                <ArrowUpRight
                  className="h-4 w-4 text-[#7B8796] transition group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-[#465568] dark:text-white/40 dark:group-hover:text-white"
                  strokeWidth={1.75}
                />
              </div>
              <div>
                <div className="text-sm font-semibold text-[#465568] dark:text-white">
                  Explorer Casa
                </div>
                <div className="mt-0.5 text-[11px] text-[#5D6A7B] dark:text-slate-400">
                  Carte certifiée
                </div>
              </div>
            </Link>

            <button
              type="button"
              onClick={runQuickDemo}
              disabled={runningDemo}
              className="group relative flex h-[88px] flex-col justify-between overflow-hidden rounded-2xl border border-[#465568]/20 bg-[#465568] p-3.5 text-left text-white shadow-[0_10px_28px_rgba(70,85,104,0.22)] transition hover:bg-[#374454] active:scale-[0.98] disabled:opacity-60 dark:border-white/[0.12] dark:bg-gradient-to-br dark:from-[#263244] dark:via-[#1B2431] dark:to-[#121821] dark:shadow-none dark:hover:border-white/25"
            >
              <div className="flex items-center justify-between text-white/85">
                {runningDemo ? (
                  <Loader2 className="h-[18px] w-[18px] animate-spin" strokeWidth={1.75} />
                ) : (
                  <Zap className="h-[18px] w-[18px]" strokeWidth={1.75} />
                )}
                <ArrowUpRight
                  className="h-4 w-4 text-white/60 transition group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-white"
                  strokeWidth={1.75}
                />
              </div>
              <div>
                <div className="text-sm font-semibold text-white">
                  {runningDemo ? "Chargement..." : "Démo Rapide"}
                </div>
                <div className="mt-0.5 text-[11px] text-white/75 dark:text-slate-400">
                  Bourgogne live
                </div>
              </div>
            </button>
          </motion.div>
        </motion.div>
      </div>

      {/* Bottom-Sheet Modal: Gemini Voice / Text Health Profile */}
      {profileSheetOpen && (
        <div className="fixed inset-0 z-[600] flex items-end justify-center bg-[#0F141B]/55 backdrop-blur-sm dark:bg-black/70 sm:items-center sm:p-4">
          <div className="w-full max-w-[420px] rounded-t-3xl border border-[#CBD5E1] bg-white p-5 pb-7 shadow-2xl dark:border-white/[0.14] dark:bg-[#171E28] sm:rounded-3xl">
            <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-[#CBD5E1] dark:bg-white/15 sm:hidden" />

            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <AiOrb
                  size="sm"
                  active={recording || parsingAudio}
                  tone={recording ? "amber" : "emerald"}
                />
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-base font-semibold text-[#465568] dark:text-white">
                    Profil Santé IA
                  </h2>
                  {voiceEngine && (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-[#CBD5E1] bg-[#F9FAFC] px-2.5 py-0.5 text-[10px] font-medium text-[#465568] dark:border-white/[0.12] dark:bg-white/[0.06] dark:text-white/75">
                      {voiceEngine === "gemini" && (
                        <span className="h-1.5 w-1.5 rounded-full bg-[#10B981]" />
                      )}
                      <span>{voiceEngine === "gemini" ? "IA Gemini Active" : "Moteur OMS"}</span>
                    </span>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setProfileSheetOpen(false)}
                aria-label="Fermer"
                className="flex h-8 w-8 items-center justify-center rounded-full bg-[#F4F4F4] text-[#465568] hover:bg-[#E4E7EC] dark:bg-white/[0.08] dark:text-white/70 dark:hover:text-white"
              >
                <X className="h-4 w-4" strokeWidth={1.75} />
              </button>
            </div>

            <div className="mt-4 space-y-3">
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={toggleVoiceRecording}
                  disabled={parsingAudio}
                  className={`flex shrink-0 items-center justify-center gap-2 rounded-full px-4 py-2.5 text-xs font-semibold transition ${
                    recording
                      ? "animate-pulse bg-red-500 text-white"
                      : "bg-[#465568] text-white hover:bg-[#374454] dark:bg-white dark:text-[#0F141B] dark:hover:bg-white/90"
                  }`}
                >
                  {parsingAudio ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.75} />
                  ) : recording ? (
                    <Square className="h-3.5 w-3.5" strokeWidth={1.75} />
                  ) : (
                    <Mic className="h-3.5 w-3.5" strokeWidth={1.75} />
                  )}
                  <span>{parsingAudio ? "Analyse..." : recording ? "Stop" : "Vocal Darija"}</span>
                </button>

                <input
                  type="text"
                  value={customNote}
                  onChange={(e) => setCustomNote(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      parseTextProfile(customNote);
                    }
                  }}
                  placeholder="Ex: عندي الضيقة أو الروماتيزم..."
                  className="w-full min-w-0 rounded-full border border-[#CBD5E1] bg-[#F9FAFC] px-4 py-2.5 text-xs text-[#2B3645] placeholder:text-[#7B8796] focus:border-[#465568] focus:outline-none dark:border-white/[0.14] dark:bg-[#0F141B] dark:text-white dark:placeholder:text-white/35 dark:focus:border-white/30"
                />
              </div>

              {aiTags.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {aiTags.map((tag) => (
                    <span
                      key={tag}
                      className="rounded-full border border-[#CBD5E1] bg-[#F9FAFC] px-2.5 py-0.5 text-[11px] text-[#465568] dark:border-white/[0.10] dark:bg-white/[0.06] dark:text-white/75"
                    >
                      #{tag}
                    </span>
                  ))}
                </div>
              )}

              <div className="grid grid-cols-2 gap-2 pt-1">
                {HEALTH_PROFILES.map((p) => {
                  const active = selected === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setSelected(p.id)}
                      className={`flex items-center justify-between rounded-2xl border px-3.5 py-3 text-left transition ${
                        active
                          ? "border-[#465568] bg-[#465568]/10 text-[#465568] dark:border-white/30 dark:bg-white/[0.12] dark:text-white"
                          : "border-[#E4E7EC] bg-[#F9FAFC] text-[#5D6A7B] hover:border-[#CBD5E1] dark:border-white/[0.08] dark:bg-white/[0.04] dark:text-white/65 dark:hover:border-white/15"
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="truncate text-xs font-semibold text-[#2B3645] dark:text-white">
                          {p.label}
                        </div>
                        <div className="mt-0.5 truncate text-[10px] text-[#5D6A7B] dark:text-white/45">
                          {p.darija}
                        </div>
                      </div>
                      {active && <Check className="h-3.5 w-3.5 shrink-0 text-[#10B981]" strokeWidth={2} />}
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={handleSaveSheet}
                className="mt-2 flex h-12 w-full items-center justify-center rounded-full bg-[#465568] text-sm font-semibold text-white transition hover:bg-[#374454] dark:bg-white dark:text-[#0F141B] dark:hover:bg-white/90"
              >
                Appliquer le profil
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
