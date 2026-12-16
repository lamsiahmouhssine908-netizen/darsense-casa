"use client";

import { useState, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowRight, ShieldCheck, Sun, Volume2, Camera, Wifi, Mic, Square, Loader2 } from "lucide-react";
import { HEALTH_PROFILES, HealthProfileId } from "@/lib/types";
import { getSavedProfile, saveProfile } from "@/lib/storage";

export default function HomePage() {
  const router = useRouter();
  const [selected, setSelected] = useState<HealthProfileId>("standard");
  const [customNote, setCustomNote] = useState("");
  const [aiTags, setAiTags] = useState<string[]>([]); const [voiceEngine, setVoiceEngine] = useState<"gemini" | "oms-fallback" | null>(null);
  const [recording, setRecording] = useState(false);
  const [parsingAudio, setParsingAudio] = useState(false);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  useEffect(() => {
    const saved = getSavedProfile();
    setSelected(saved.profile);
    setCustomNote(saved.customNote);
  }, []);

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
            if (Array.isArray(data.tags)) setAiTags(data.tags); if (data.engine) setVoiceEngine(data.engine);
          } finally {
            setParsingAudio(false);
          }
        };
        reader.readAsDataURL(blob);
      };

      recorder.start();
      setRecording(true);
    } catch {
      setCustomNote("عندي الضيقة وما كنحملش الرطوبة والصداع");
      setSelected("asthma");
    }
  };

  const handleStart = () => {
    saveProfile(selected, customNote.trim());
    router.push("/scan");
  };

  return (
    <div className="space-y-10">
      <section className="space-y-5 border-b border-zinc-800 pb-8">
        <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 font-mono text-xs text-emerald-400">
          <ShieldCheck className="h-3.5 w-3.5" />
          <span>LABORATOIRE VIRTUEL • NORMES OMS • ANONYME (LOI 09-08)</span>
        </div>

        <h1 className="max-w-3xl text-3xl font-bold tracking-tight text-white sm:text-5xl">
          Le scanner <span className="text-emerald-400">Rayon-X</span> qualité de vie & santé avant de louer à Casablanca.
        </h1>

        <p className="max-w-2xl text-sm leading-relaxed text-zinc-400 sm:text-base">
          Diagnostiquez en 60 secondes l&apos;ensoleillement, l&apos;isolation phonique, l&apos;humidité cachée des murs et la couverture 4G/5G — puis vérifiez si ce logement est compatible avec votre santé.
        </p>

        <div className="grid grid-cols-2 gap-2 pt-2 sm:grid-cols-4">
          {[
            { icon: Sun, label: "Radar Solaire", sub: "Boussole + Open-Meteo" },
            { icon: Volume2, label: "Oscilloscope dB", sub: "Bruit + Écho Clap" },
            { icon: Camera, label: "Vision Murs IA", sub: "Humidité & Ghmouliya" },
            { icon: Wifi, label: "4G/5G + Quartier", sub: "Débit & Commodités" },
          ].map((item) => (
            <div key={item.label} className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-3">
              <item.icon className="mb-2 h-4 w-4 text-emerald-400" />
              <div className="text-xs font-semibold text-zinc-100">{item.label}</div>
              <div className="text-[11px] text-zinc-500">{item.sub}</div>
            </div>
          ))}
        </div>
      </section>

      <section className="space-y-4">
        <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-end">
          <div>
            <p className="font-mono text-xs uppercase tracking-wider text-emerald-400">Étape 0 • Assistant Santé Darija</p>
            <h2 className="text-xl font-semibold text-white">Dites-nous vos sensibilités (Vocal Darija ou Tag)</h2>
          </div>
          <span className="text-xs text-zinc-500">Aucun dossier médical stocké</span>
        </div>

        <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <button
              type="button"
              onClick={toggleVoiceRecording}
              disabled={parsingAudio}
              className={`flex shrink-0 items-center justify-center gap-2 rounded-xl px-4 py-3 text-xs font-bold transition ${
                recording
                  ? "animate-pulse bg-red-500 text-white"
                  : "border border-emerald-500/40 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25"
              }`}
            >
              {parsingAudio ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : recording ? (
                <Square className="h-4 w-4" />
              ) : (
                <Mic className="h-4 w-4" />
              )}
              <span>
                {parsingAudio
                  ? "Gemini analyse votre voix..."
                  : recording
                  ? "Arrêter l'enregistrement"
                  : "Parler en Darija / FR"}
              </span>
            </button>

            <input
              type="text"
              value={customNote}
              onChange={(e) => setCustomNote(e.target.value)}
              placeholder="Ex: عندي الضيقة وما كنحملش الرطوبة وكنخدم من الدار..."
              className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-3 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-emerald-500 focus:outline-none"
            />
          </div>

          {(aiTags.length > 0 || voiceEngine) && (
            <div className="mt-3 flex flex-wrap items-center gap-1.5">{voiceEngine && (<span className={`rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold ${voiceEngine === "gemini" ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300" : "border-zinc-700 bg-zinc-800/80 text-zinc-300"}`}>{voiceEngine === "gemini" ? "IA Gemini Active" : "Moteur OMS"}</span>)}
              {aiTags.map((t) => (
                <span key={t} className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 font-mono text-[10px] text-emerald-300">
                  #{t}
                </span>
              ))}
            </div>
          )}
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          {HEALTH_PROFILES.map((p) => {
            const active = selected === p.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => setSelected(p.id)}
                className={`rounded-xl border p-4 text-left transition ${
                  active ? "border-emerald-500 bg-emerald-500/10" : "border-zinc-800 bg-zinc-900/50 hover:border-zinc-700"
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-zinc-100">{p.label}</span>
                  <span className="font-mono text-xs text-emerald-400">{p.darija}</span>
                </div>
                <p className="mt-1.5 text-xs text-zinc-400">{p.desc}</p>
              </button>
            );
          })}
        </div>

        <div className="flex flex-col gap-3 pt-2 sm:flex-row">
          <button
            type="button"
            onClick={handleStart}
            className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-500 px-6 py-3.5 text-sm font-bold text-zinc-950 transition hover:bg-emerald-400"
          >
            <span>Démarrer le Labo Virtuel</span>
            <ArrowRight className="h-4 w-4" />
          </button>
          <Link
            href="/explore"
            className="flex items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900 px-5 py-3.5 text-sm font-medium text-zinc-300 transition hover:border-zinc-600"
          >
            Carte Santé Casablanca →
          </Link>
        </div>
      </section>
    </div>
  );
}
