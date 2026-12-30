"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  Activity,
  ArrowLeft,
  Bot,
  CheckCircle2,
  Cloud,
  Cpu,
  Database,
  Droplets,
  HardDrive,
  Loader2,
  Play,
  Radio,
  RefreshCw,
  ShieldCheck,
  Terminal,
  Volume2,
  Wifi,
  Zap,
} from "lucide-react";
import HomeInspectorLogo from "@/components/HomeInspectorLogo";
import ThemeToggle from "@/components/ThemeToggle";
import { triggerHaptic } from "@/lib/haptics";

interface CloudStatusResponse {
  platform: string;
  compliance: string;
  services: {
    huaweiRds: { status: string; latencyMs: number };
    huaweiDcsRedis: { status: string; latencyMs: number };
    huaweiModelArtsVision: { status: string };
    huaweiModelArtsLlm: { status: string };
    huaweiIotda: { status: string };
    huaweiObs: { status: string; bucket: string };
  };
  timestamp: string;
}

interface HeatmapZone {
  neighborhood: string;
  scansCount: number;
  avgScore: number;
  avgNoiseDb: number;
  avgHumidityRisk: number;
  avg5gMbps: number;
  deadZone5g: boolean;
}

interface HeatmapResponse {
  source: string;
  latencyMs: number;
  city: string;
  law0908Anonymized: boolean;
  zones: HeatmapZone[];
}

interface AgentSkillInfo {
  id: string;
  name: string;
  shortDesc: string;
  huaweiServices: string[];
}

interface AgentExecutionResult {
  skill: string;
  title: string;
  status: "ok" | "warning" | "simulated";
  executionMs: number;
  summary: string;
  steps: { label: string; state: "pass" | "warn" | "info"; detail: string }[];
  artifactTitle?: string;
  artifactCode?: string;
  metrics?: Record<string, string | number | boolean>;
  timestamp: string;
}

export default function CloudOpsPage() {
  const [cloudStatus, setCloudStatus] = useState<CloudStatusResponse | null>(null);
  const [heatmap, setHeatmap] = useState<HeatmapResponse | null>(null);
  const [skills, setSkills] = useState<AgentSkillInfo[]>([]);
  const [runningSkill, setRunningSkill] = useState<string | null>(null);
  const [promptInput, setPromptInput] = useState("");
  const [lastResult, setLastResult] = useState<AgentExecutionResult | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const loadAll = async () => {
    setRefreshing(true);
    try {
      const [stRes, hmRes, agRes] = await Promise.all([
        fetch("/api/cloud-status", { cache: "no-store" }).then((r) => r.json()),
        fetch("/api/heatmap", { cache: "no-store" }).then((r) => r.json()),
        fetch("/api/huawei-agent", { cache: "no-store" }).then((r) => r.json()),
      ]);
      setCloudStatus(stRes);
      setHeatmap(hmRes);
      if (Array.isArray(agRes?.skills)) setSkills(agRes.skills);
    } finally {
      setRefreshing(false);
    }
  };

  useEffect(() => {
    void loadAll();
  }, []);

  const executeSkill = async (payload: { skill?: string; prompt?: string }) => {
    triggerHaptic("tap");
    setRunningSkill(payload.skill || "custom");
    try {
      const res = await fetch("/api/huawei-agent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        const data = (await res.json()) as AgentExecutionResult;
        setLastResult(data);
      }
    } finally {
      setRunningSkill(null);
    }
  };

  const svcCards = cloudStatus
    ? [
        {
          label: "Huawei Cloud RDS",
          sub: "MySQL 8.0 / GaussDB",
          status: cloudStatus.services.huaweiRds.status,
          meta: cloudStatus.services.huaweiRds.latencyMs
            ? `${cloudStatus.services.huaweiRds.latencyMs} ms`
            : "Loi 09-08",
          icon: Database,
        },
        {
          label: "Huawei DCS Redis",
          sub: "Cache <10ms & Overpass",
          status: cloudStatus.services.huaweiDcsRedis.status,
          meta: cloudStatus.services.huaweiDcsRedis.latencyMs
            ? `${cloudStatus.services.huaweiDcsRedis.latencyMs} ms`
            : "TTL 6h",
          icon: Zap,
        },
        {
          label: "Huawei ModelArts",
          sub: "Vision 360° & Scoring OMS",
          status: cloudStatus.services.huaweiModelArtsVision.status,
          meta: "MindSpore Lite",
          icon: Cpu,
        },
        {
          label: "Huawei Cloud IoTDA",
          sub: "Boîtiers BLE 5.0 B2B",
          status: cloudStatus.services.huaweiIotda.status,
          meta: "HMAC-SHA256",
          icon: Radio,
        },
        {
          label: "Huawei Cloud OBS",
          sub: cloudStatus.services.huaweiObs.bucket,
          status: cloudStatus.services.huaweiObs.status,
          meta: "SSE-KMS",
          icon: HardDrive,
        },
      ]
    : [];

  return (
    <div className="min-h-screen bg-[#F4F6F9] pb-28 text-[#1E293B] dark:bg-[#0F141B] dark:text-white">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 border-b border-[#CBD5E1]/80 bg-white/90 backdrop-blur-xl dark:border-white/[0.08] dark:bg-[#0F141B]/90">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-3">
            <Link
              href="/"
              aria-label="Retour à l'accueil"
              className="flex h-9 w-9 items-center justify-center rounded-full border border-[#CBD5E1] bg-white text-[#465568] transition hover:bg-slate-100 dark:border-white/[0.14] dark:bg-white/[0.06] dark:text-white"
            >
              <ArrowLeft className="h-4 w-4" />
            </Link>
            <HomeInspectorLogo variant="lockup" className="h-6 w-auto" />
            <span className="hidden rounded-full border border-[#CF0A2C]/30 bg-[#CF0A2C]/10 px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider text-[#CF0A2C] dark:text-[#FB7185] sm:inline-flex">
              Huawei Cloud · Topic 1
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void loadAll()}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#CBD5E1] bg-white px-3 py-1.5 text-xs font-semibold text-[#465568] transition hover:bg-slate-100 dark:border-white/[0.14] dark:bg-white/[0.06] dark:text-white"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
              <span className="hidden sm:inline">Actualiser</span>
            </button>
            <ThemeToggle size="sm" />
          </div>
        </div>
      </header>

      <main className="mx-auto flex max-w-6xl flex-col gap-6 px-4 pt-6 sm:px-6">
        {/* Hero Banner */}
        <section className="relative overflow-hidden rounded-3xl border border-[#263242] bg-[#0F141B] p-6 text-white shadow-[0_14px_38px_rgba(15,20,27,0.22)]">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="max-w-2xl">
              <div className="inline-flex items-center gap-2 rounded-full border border-[#10B981]/35 bg-[#10B981]/15 px-3 py-1 font-mono text-[10.5px] font-bold uppercase tracking-wider text-[#34D399]">
                <Cloud className="h-3.5 w-3.5" />
                <span>Huawei ICT Competition 2026–2027 · Northern Africa (Morocco)</span>
              </div>
              <h1 className="mt-3 text-2xl font-bold tracking-tight sm:text-3xl">
                Huawei Cloud AI Agent &amp; Smart City Command Center
              </h1>
              <p className="mt-2 text-sm leading-relaxed text-slate-300">
                Pilotage en direct des services <strong className="text-white">Huawei Cloud RDS</strong>,{" "}
                <strong className="text-white">DCS for Redis</strong>,{" "}
                <strong className="text-white">ModelArts</strong>,{" "}
                <strong className="text-white">IoTDA</strong> et{" "}
                <strong className="text-white">OBS</strong> via nos{" "}
                <strong className="text-[#34D399]">AI Agent Skills</strong> — avec cartographie Smart City &amp; 5G Indoor Dead Zones de Casablanca.
              </p>
            </div>
            <div className="flex flex-col items-end gap-1.5 text-right font-mono text-[11px] text-slate-400">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.08] px-3 py-1 text-emerald-300">
                <ShieldCheck className="h-3.5 w-3.5" />
                <span>Loi 09-08 Anonymisé</span>
              </span>
              <span>FSBM · Université Hassan II</span>
            </div>
          </div>

          {/* 5 Huawei Cloud Service Cards */}
          <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {svcCards.map((s) => {
              const Icon = s.icon;
              const isLive = s.status === "live" || s.status === "configured" || s.status === "active";
              return (
                <div
                  key={s.label}
                  className="rounded-2xl border border-white/[0.10] bg-[#171E28]/90 p-3.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <Icon className="h-4 w-4 text-[#34D399]" />
                    <span
                      className={`rounded-full px-2 py-0.5 font-mono text-[9.5px] font-bold uppercase ${
                        isLive
                          ? "bg-[#10B981]/20 text-[#34D399]"
                          : "bg-sky-500/20 text-sky-300"
                      }`}
                    >
                      {s.status}
                    </span>
                  </div>
                  <div className="mt-2.5 text-xs font-bold text-white">{s.label}</div>
                  <div className="mt-0.5 truncate text-[10.5px] text-slate-400">{s.sub}</div>
                  <div className="mt-2 font-mono text-[10px] text-emerald-300">{s.meta}</div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Interactive AI Agent & Huawei Cloud Skills Console */}
        <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="flex flex-col gap-4 rounded-3xl border border-[#CBD5E1] bg-white p-5 shadow-sm dark:border-white/[0.10] dark:bg-[#171E28] lg:col-span-5">
            <div className="flex items-center gap-2.5">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#CF0A2C]/12 text-[#CF0A2C] dark:text-[#FB7185]">
                <Bot className="h-5 w-5" />
              </span>
              <div>
                <h2 className="text-base font-bold text-[#0F141B] dark:text-white">
                  AI Agent Skills · Huawei Cloud
                </h2>
                <p className="text-xs text-[#64748B] dark:text-slate-400">
                  Exécutez une compétence IaC, benchmark, IoTDA ou Smart City
                </p>
              </div>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!promptInput.trim()) return;
                void executeSkill({ prompt: promptInput });
              }}
              className="flex gap-2"
            >
              <input
                type="text"
                value={promptInput}
                onChange={(e) => setPromptInput(e.target.value)}
                placeholder="Ex: Provision RDS & Redis, benchmark cache, 5G..."
                className="flex-1 rounded-xl border border-[#CBD5E1] bg-[#F8FAFC] px-3 py-2 text-xs text-[#0F141B] outline-none focus:border-[#10B981] dark:border-white/[0.14] dark:bg-[#0F141B] dark:text-white"
              />
              <button
                type="submit"
                disabled={Boolean(runningSkill)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#0F141B] px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-[#1E293B] disabled:opacity-60 dark:bg-[#10B981] dark:text-[#0F141B]"
              >
                <Play className="h-3.5 w-3.5" />
                <span>Run</span>
              </button>
            </form>

            <div className="flex flex-col gap-2">
              {skills.map((sk) => {
                const isRunning = runningSkill === sk.id;
                return (
                  <button
                    key={sk.id}
                    type="button"
                    disabled={Boolean(runningSkill)}
                    onClick={() => void executeSkill({ skill: sk.id })}
                    className="group flex flex-col gap-1 rounded-2xl border border-[#CBD5E1] bg-[#F8FAFC] p-3 text-left transition hover:border-[#10B981] hover:bg-[#ECFDF5]/60 disabled:opacity-60 dark:border-white/[0.10] dark:bg-[#0F141B]/70 dark:hover:border-[#10B981]/60"
                  >
                    <div className="flex w-full items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[#0F141B] dark:text-white">
                        {sk.name}
                      </span>
                      {isRunning ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-[#10B981]" />
                      ) : (
                        <span className="font-mono text-[10px] font-bold text-[#059669] dark:text-[#34D399]">
                          RUN →
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-[#5D6A7B] dark:text-slate-400">
                      {sk.shortDesc}
                    </p>
                    <div className="mt-1 flex flex-wrap gap-1">
                      {sk.huaweiServices.map((tag) => (
                        <span
                          key={tag}
                          className="rounded-md bg-white px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-[#465568] ring-1 ring-[#CBD5E1] dark:bg-white/[0.06] dark:text-slate-300 dark:ring-white/[0.10]"
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Agent Execution Trace Panel */}
          <div className="flex flex-col gap-4 rounded-3xl border border-[#CBD5E1] bg-white p-5 shadow-sm dark:border-white/[0.10] dark:bg-[#171E28] lg:col-span-7">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Terminal className="h-4 w-4 text-[#10B981]" />
                <h2 className="text-base font-bold text-[#0F141B] dark:text-white">
                  Trace d&apos;Exécution AI Agent
                </h2>
              </div>
              {lastResult && (
                <span className="rounded-full bg-[#ECFDF5] px-2.5 py-0.5 font-mono text-[10px] font-bold text-[#059669] dark:bg-[#10B981]/15 dark:text-[#34D399]">
                  {lastResult.executionMs} ms · {lastResult.status.toUpperCase()}
                </span>
              )}
            </div>

            {lastResult ? (
              <div className="flex flex-col gap-3.5">
                <div className="rounded-2xl border border-[#10B981]/30 bg-[#ECFDF5]/70 p-3.5 dark:border-[#10B981]/25 dark:bg-[#10B981]/10">
                  <div className="text-sm font-bold text-[#0F141B] dark:text-white">
                    {lastResult.title}
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-[#334155] dark:text-slate-200">
                    {lastResult.summary}
                  </p>
                </div>

                <div className="flex flex-col gap-2">
                  {lastResult.steps.map((st, idx) => (
                    <div
                      key={idx}
                      className="flex items-start gap-2.5 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3 dark:border-white/[0.08] dark:bg-[#0F141B]/60"
                    >
                      <CheckCircle2
                        className={`mt-0.5 h-4 w-4 shrink-0 ${
                          st.state === "pass"
                            ? "text-[#10B981]"
                            : st.state === "warn"
                            ? "text-amber-500"
                            : "text-sky-500"
                        }`}
                      />
                      <div>
                        <div className="text-xs font-bold text-[#0F141B] dark:text-white">
                          {st.label}
                        </div>
                        <div className="mt-0.5 text-[11px] text-[#5D6A7B] dark:text-slate-300">
                          {st.detail}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                {lastResult.artifactCode && (
                  <div className="overflow-hidden rounded-2xl border border-[#263242] bg-[#0F141B]">
                    <div className="flex items-center justify-between border-b border-white/[0.08] px-3.5 py-2 font-mono text-[10px] font-bold uppercase tracking-wider text-[#34D399]">
                      <span>{lastResult.artifactTitle || "Generated Artifact"}</span>
                      <span className="text-slate-400">Huawei Cloud Skill</span>
                    </div>
                    <pre className="overflow-x-auto p-3.5 font-mono text-[11px] leading-relaxed text-slate-200">
                      {lastResult.artifactCode}
                    </pre>
                  </div>
                )}
              </div>
            ) : (
              <div className="flex flex-1 flex-col items-center justify-center rounded-2xl border border-dashed border-[#CBD5E1] p-8 text-center dark:border-white/[0.14]">
                <Activity className="h-8 w-8 text-[#10B981]" />
                <p className="mt-3 text-sm font-semibold text-[#0F141B] dark:text-white">
                  Prêt pour une démonstration en direct devant le jury Huawei
                </p>
                <p className="mt-1 max-w-md text-xs text-[#64748B] dark:text-slate-400">
                  Cliquez sur une compétence à gauche (ex. <strong>Provision RDS + Redis + OBS</strong> ou{" "}
                  <strong>Vérifier Flotte IoT BLE</strong>) pour lancer le workflow automatisé.
                </p>
              </div>
            )}
          </div>
        </section>

        {/* Smart City Urban Quality & 5G Indoor Dead Zones Heatmap */}
        <section className="rounded-3xl border border-[#CBD5E1] bg-white p-5 shadow-sm dark:border-white/[0.10] dark:bg-[#171E28]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-[#0F141B] dark:text-white">
                Smart City Casablanca · Urban Quality Heatmap &amp; 5G Indoor Dead Zones
              </h2>
              <p className="text-xs text-[#64748B] dark:text-slate-400">
                Agrégation anonymisée (Loi 09-08) servie par Huawei Cloud DCS Redis &amp; RDS
              </p>
            </div>
            {heatmap && (
              <div className="flex items-center gap-2 font-mono text-[10.5px]">
                <span className="rounded-full bg-[#ECFDF5] px-2.5 py-1 font-bold text-[#059669] dark:bg-[#10B981]/15 dark:text-[#34D399]">
                  Source: {heatmap.source}
                </span>
                <span className="rounded-full bg-slate-100 px-2.5 py-1 font-bold text-[#465568] dark:bg-white/10 dark:text-slate-200">
                  {heatmap.latencyMs} ms
                </span>
              </div>
            )}
          </div>

          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {heatmap?.zones.map((z) => (
              <div
                key={z.neighborhood}
                className="rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] p-4 dark:border-white/[0.08] dark:bg-[#0F141B]/70"
              >
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-sm font-bold text-[#0F141B] dark:text-white">
                      {z.neighborhood}
                    </div>
                    <div className="text-[11px] text-[#64748B] dark:text-slate-400">
                      {z.scansCount} diagnostic(s) agrégé(s)
                    </div>
                  </div>
                  <div className="rounded-xl bg-[#0F141B] px-2.5 py-1 font-mono text-sm font-bold text-[#34D399] dark:bg-[#10B981]/20">
                    {z.avgScore}/100
                  </div>
                </div>

                <div className="mt-3 grid grid-cols-3 gap-2 text-center text-[11px]">
                  <div className="rounded-xl bg-white p-2 dark:bg-white/[0.05]">
                    <Volume2 className="mx-auto h-3.5 w-3.5 text-[#465568] dark:text-slate-300" />
                    <div className="mt-1 font-bold">{z.avgNoiseDb} dB</div>
                    <div className="text-[9.5px] text-[#64748B]">OMS &lt;45</div>
                  </div>
                  <div className="rounded-xl bg-white p-2 dark:bg-white/[0.05]">
                    <Droplets className="mx-auto h-3.5 w-3.5 text-sky-500" />
                    <div className="mt-1 font-bold">{z.avgHumidityRisk}%</div>
                    <div className="text-[9.5px] text-[#64748B]">Humidité</div>
                  </div>
                  <div className="rounded-xl bg-white p-2 dark:bg-white/[0.05]">
                    <Wifi className="mx-auto h-3.5 w-3.5 text-[#10B981]" />
                    <div className="mt-1 font-bold">{z.avg5gMbps} Mb</div>
                    <div className="text-[9.5px] text-[#64748B]">4G/5G</div>
                  </div>
                </div>

                {z.deadZone5g && (
                  <div className="mt-2.5 rounded-lg bg-rose-500/15 px-2.5 py-1 text-center font-mono text-[10px] font-bold text-rose-600 dark:text-rose-300">
                    ⚠ INDOOR 5G DEAD ZONE DETECTED (&lt;15 Mbps)
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}
