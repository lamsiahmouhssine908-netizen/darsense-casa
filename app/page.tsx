"use client";

import { useState, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  Map,
  MoreHorizontal,
  Mic,
  Square,
  Loader2,
  X,
  ArrowUpRight,
  Zap,
  Check,
} from "lucide-react";
import { HEALTH_PROFILES, HealthProfileId } from "@/lib/types";
import { getSavedProfile, saveProfile, saveScanAsync } from "@/lib/storage";

export default function HomePage() {
  const router = useRouter();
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
      const wall = {
        humidityRisk: 76,
        moldDetected: true,
        fissuresDetected: false,
        visualSummary: "Cloques de peinture et début de moisissure sombre détectés dans l'angle supérieur du mur.",
        wallScore: 31,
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
      }).then((r) => r.json());

      const healthRes = await fetch("/api/health-match", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          solar,
          acoustic,
          wall,
          network,
          amenities: neighRes.amenities || [],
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
        healthMatch: healthRes,
      });

      router.push(`/report?id=${id}`);
    } catch {
      setRunningDemo(false);
    }
  };

  const hasCustomProfile = selected !== "standard" || customNote.trim().length > 0;

  return (
    <div className="relative min-h-[100dvh] w-full overflow-x-hidden bg-[#0D0F14] sm:flex sm:items-center sm:justify-center sm:px-6 sm:py-10">
      {/* Desktop ambient blurred backdrop */}
      <div className="pointer-events-none fixed inset-0 hidden sm:block">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/hero-casa.jpg"
          alt=""
          aria-hidden="true"
          className="h-full w-full scale-110 object-cover opacity-25 blur-3xl"
        />
        <div className="absolute inset-0 bg-[#0D0F14]/80" />
      </div>

      {/* Main Mobile-First Vertical Canvas (Edge-to-edge on mobile, sleek showcase on desktop) */}
      <div className="relative mx-auto flex min-h-[100dvh] w-full flex-col overflow-hidden bg-[#0D0F14] sm:min-h-[820px] sm:max-w-[420px] sm:rounded-[38px] sm:border sm:border-white/[0.12] sm:shadow-[0_30px_100px_rgba(0,0,0,0.75)]">
        {/* 1. Full-bleed Hero Photograph (Upper ~58%) */}
        <div className="pointer-events-none absolute inset-x-0 top-0 h-[535px] overflow-hidden">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/hero-casa.jpg"
            alt="Clé d'appartement face à un immeuble ensoleillé à Casablanca"
            loading="eager"
            decoding="async"
            className="h-full w-full object-cover object-center"
          />
          {/* Progressive optical blur over lower hero portion */}
          <div className="hero-progressive-blur absolute inset-x-0 bottom-0 h-[250px]" />
          {/* Seamless dark obsidian vertical scrim */}
          <div className="absolute inset-0 bg-gradient-to-b from-black/15 via-[#0D0F14]/25 via-[54%] to-[#0D0F14]" />
        </div>

        {/* 2. Top Floating Bar (2 circular frosted-glass icon buttons only) */}
        <header className="relative z-20 flex items-center justify-between px-5 pt-5">
          <Link
            href="/explore"
            aria-label="Explorer la carte Casablanca"
            className="flex h-11 w-11 items-center justify-center rounded-full border border-white/[0.16] bg-black/35 text-white backdrop-blur-xl transition hover:bg-black/50 active:scale-95"
          >
            <Map className="h-[18px] w-[18px]" strokeWidth={1.75} />
          </Link>

          <button
            type="button"
            onClick={runQuickDemo}
            disabled={runningDemo}
            aria-label="Lancer la démo rapide"
            title="Démo Rapide"
            className="flex h-11 w-11 items-center justify-center rounded-full border border-white/[0.16] bg-black/35 text-white backdrop-blur-xl transition hover:bg-black/50 active:scale-95 disabled:opacity-60"
          >
            {runningDemo ? (
              <Loader2 className="h-[18px] w-[18px] animate-spin" strokeWidth={1.75} />
            ) : (
              <MoreHorizontal className="h-[18px] w-[18px]" strokeWidth={1.75} />
            )}
          </button>
        </header>

        {/* Main Content Stack over the blur transition */}
        <div className="relative z-10 mt-auto flex flex-col gap-6 px-5 pb-[calc(env(safe-area-inset-bottom)+6rem)] pt-[275px] sm:pb-8">
          {/* 3. Centered Title Block */}
          <div className="text-center">
            <h1 className="text-[36px] font-bold leading-none tracking-[-0.03em] text-white drop-shadow-[0_2px_18px_rgba(0,0,0,0.45)]">
              DarSense
            </h1>
            <p className="mt-2 inline-flex items-center justify-center gap-2 text-sm font-normal text-white/70">
              <span className="h-1.5 w-1.5 rounded-full bg-[#10B981]" />
              <span>Casablanca • Habitat Sain</span>
            </p>
          </div>

          {/* 4. Primary Action Row (White Pill CTA + Circular Frosted Voice/Profile Trigger) */}
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={handleStartScan}
              className="flex h-[52px] flex-1 items-center justify-center rounded-full bg-white px-6 text-[15px] font-semibold tracking-[-0.01em] text-[#0D0F14] transition hover:bg-white/90 active:scale-[0.99]"
            >
              Scanner un logement
            </button>

            <button
              type="button"
              onClick={() => setProfileSheetOpen(true)}
              aria-label="Profil santé vocal Gemini"
              className="relative flex h-[52px] w-[52px] shrink-0 items-center justify-center rounded-full border border-white/[0.14] bg-white/[0.08] text-white backdrop-blur-xl transition hover:bg-white/[0.14] active:scale-95"
            >
              <Mic className="h-[19px] w-[19px]" strokeWidth={1.75} />
              {hasCustomProfile && (
                <span className="absolute right-3 top-3 h-2 w-2 rounded-full bg-[#10B981] ring-2 ring-[#0D0F14]" />
              )}
            </button>
          </div>

          {/* 5. 3-Column Minimal Metric Row (No boxes, no borders, no icons) */}
          <div className="grid grid-cols-3 pt-1 text-center">
            <div>
              <div className="text-[22px] font-semibold leading-tight tracking-tight text-white">4</div>
              <div className="mt-0.5 text-xs text-white/50">Capteurs</div>
            </div>
            <div>
              <div className="text-[22px] font-semibold leading-tight tracking-tight text-white">360°</div>
              <div className="mt-0.5 text-xs text-white/50">Scan IA</div>
            </div>
            <div>
              <div className="text-[22px] font-semibold leading-tight tracking-tight text-white">OMS</div>
              <div className="mt-0.5 text-xs text-white/50">Normes</div>
            </div>
          </div>

          {/* 6. Single Minimal Glass Bio Card */}
          <div className="rounded-2xl border border-white/[0.10] bg-white/[0.06] px-4 py-3.5 backdrop-blur-xl">
            <p className="text-[13px] leading-relaxed text-white/80">
              Analysez l&apos;ensoleillement, le bruit, l&apos;humidité 360° et le réseau avant de louer à Casablanca.
            </p>
          </div>

          {/* 7. Bottom 2-Column Visual Action Cards */}
          <div className="grid grid-cols-2 gap-3">
            <Link
              href="/explore"
              className="group relative flex h-[112px] flex-col justify-between overflow-hidden rounded-2xl border border-white/[0.10] bg-gradient-to-br from-[#19202C] via-[#13161D] to-[#0D0F14] p-4 transition hover:border-white/20 active:scale-[0.98]"
            >
              <div className="flex items-center justify-between text-white/75">
                <Map className="h-[18px] w-[18px]" strokeWidth={1.75} />
                <ArrowUpRight
                  className="h-4 w-4 text-white/40 transition group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-white"
                  strokeWidth={1.75}
                />
              </div>
              <div>
                <div className="text-sm font-semibold text-white">Explorer Casa</div>
                <div className="mt-0.5 text-[11px] text-white/50">Carte certifiée</div>
              </div>
            </Link>

            <button
              type="button"
              onClick={runQuickDemo}
              disabled={runningDemo}
              className="group relative flex h-[112px] flex-col justify-between overflow-hidden rounded-2xl border border-white/[0.10] bg-gradient-to-br from-[#1C1E26] via-[#13161D] to-[#0D0F14] p-4 text-left transition hover:border-white/20 active:scale-[0.98] disabled:opacity-60"
            >
              <div className="flex items-center justify-between text-white/75">
                {runningDemo ? (
                  <Loader2 className="h-[18px] w-[18px] animate-spin" strokeWidth={1.75} />
                ) : (
                  <Zap className="h-[18px] w-[18px]" strokeWidth={1.75} />
                )}
                <ArrowUpRight
                  className="h-4 w-4 text-white/40 transition group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-white"
                  strokeWidth={1.75}
                />
              </div>
              <div>
                <div className="text-sm font-semibold text-white">
                  {runningDemo ? "Chargement..." : "Démo Rapide"}
                </div>
                <div className="mt-0.5 text-[11px] text-white/50">Bourgogne live</div>
              </div>
            </button>
          </div>
        </div>
      </div>

      {/* Bottom-Sheet Modal: Gemini Voice / Text Health Profile */}
      {profileSheetOpen && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 backdrop-blur-sm sm:items-center sm:p-4">
          <div className="w-full max-w-[420px] rounded-t-3xl border border-white/[0.12] bg-[#13161D] p-5 pb-7 shadow-2xl sm:rounded-3xl">
            <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-white/15 sm:hidden" />

            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <h2 className="text-base font-semibold text-white">Profil Santé IA</h2>
                {voiceEngine && (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.12] bg-white/[0.06] px-2.5 py-0.5 text-[10px] text-white/75">
                    {voiceEngine === "gemini" && <span className="h-1.5 w-1.5 rounded-full bg-[#10B981]" />}
                    <span>{voiceEngine === "gemini" ? "IA Gemini Active" : "Moteur OMS"}</span>
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => setProfileSheetOpen(false)}
                aria-label="Fermer"
                className="flex h-8 w-8 items-center justify-center rounded-full bg-white/[0.08] text-white/70 hover:text-white"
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
                      : "bg-white text-[#0D0F14] hover:bg-white/90"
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
                  className="w-full min-w-0 rounded-full border border-white/[0.12] bg-[#0D0F14] px-4 py-2.5 text-xs text-white placeholder:text-white/35 focus:border-white/30 focus:outline-none"
                />
              </div>

              {aiTags.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {aiTags.map((tag) => (
                    <span
                      key={tag}
                      className="rounded-full border border-white/[0.10] bg-white/[0.06] px-2.5 py-0.5 text-[11px] text-white/75"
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
                          ? "border-white/30 bg-white/[0.12] text-white"
                          : "border-white/[0.08] bg-white/[0.04] text-white/65 hover:border-white/15"
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="truncate text-xs font-semibold text-white">{p.label}</div>
                        <div className="mt-0.5 truncate text-[10px] text-white/45">{p.darija}</div>
                      </div>
                      {active && <Check className="h-3.5 w-3.5 shrink-0 text-[#10B981]" strokeWidth={2} />}
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={handleSaveSheet}
                className="mt-2 flex h-12 w-full items-center justify-center rounded-full bg-white text-sm font-semibold text-[#0D0F14] transition hover:bg-white/90"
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
