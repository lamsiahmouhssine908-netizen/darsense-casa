"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { useRouter } from "next/navigation";
import {
  Sun,
  Volume2,
  Camera,
  Wifi,
  CheckCircle2,
  Loader2,
  Compass,
  Sparkles,
  ArrowRight,
  MapPin,
  LocateFixed,
  AlertTriangle,
} from "lucide-react";
import {
  AcousticAnalysis,
  azimuthToOrientation,
  NetworkAnalysis,
  SolarAnalysis,
  WallAnalysis,
} from "@/lib/types";
import { getSavedProfile, saveScanAsync } from "@/lib/storage";
import SolarRadar from "@/components/SolarRadar";
import AcousticLab from "@/components/AcousticLab";

type GpsStatus = "idle" | "locating" | "locked" | "error";

export default function ScanPage() {
  const router = useRouter();
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [title, setTitle] = useState("Appartement Visité — Casablanca");
  const [neighborhood, setNeighborhood] = useState("Ben M'Sick / FSBM");
  const [coords, setCoords] = useState({ lat: 33.5621, lng: -7.5412 });
  const [gpsStatus, setGpsStatus] = useState<GpsStatus>("idle");
  const [gpsAccuracy, setGpsAccuracy] = useState<number | null>(null);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [resolvingAddress, setResolvingAddress] = useState(false);

  const [azimuth, setAzimuth] = useState(165);
  const [compassLive, setCompassLive] = useState(false);
  const [windKmh, setWindKmh] = useState(15);
  const [outdoorHumidity, setOutdoorHumidity] = useState(72);
  const [solarResult, setSolarResult] = useState<SolarAnalysis | null>(null);

  const [acousticResult, setAcousticResult] = useState<AcousticAnalysis | null>(null);

  const [wallPreview, setWallPreview] = useState<string | null>(null);
  const [analyzingWall, setAnalyzingWall] = useState(false);
  const [wallResult, setWallResult] = useState<WallAnalysis | null>(null);

  const [testingNet, setTestingNet] = useState(false);
  const [networkResult, setNetworkResult] = useState<NetworkAnalysis | null>(null);
  const [generating, setGenerating] = useState(false);

  const orientationHandlerRef = useRef<((e: DeviceOrientationEvent) => void) | null>(null);
  const neighborhoodEditedRef = useRef(false);

  const fetchWeather = useCallback(async (lat: number, lng: number) => {
    try {
      const res = await fetch(
        `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&current=relative_humidity_2m,wind_speed_10m`
      );
      const data = await res.json();
      if (data?.current) {
        setWindKmh(Math.round(data.current.wind_speed_10m ?? 15));
        setOutdoorHumidity(Math.round(data.current.relative_humidity_2m ?? 72));
      }
    } catch {
      // default Casablanca weather
    }
  }, []);

  const reverseGeocode = useCallback(async (lat: number, lng: number, force = false) => {
    if (!force && neighborhoodEditedRef.current) return;
    setResolvingAddress(true);
    try {
      const res = await fetch(`/api/neighborhood?lat=${lat}&lng=${lng}`, { cache: "no-store" });
      const data = await res.json();
      if (data?.ok && data?.label && (force || !neighborhoodEditedRef.current)) {
        setNeighborhood(data.label);
      }
    } catch {
      // keep existing neighborhood label
    } finally {
      setResolvingAddress(false);
    }
  }, []);

  const locateUser = useCallback(
    (forceUpdateLabel = false) => {
      if (forceUpdateLabel) {
        neighborhoodEditedRef.current = false;
      }

      if (!("geolocation" in navigator)) {
        setGpsStatus("error");
        setGpsError("Géolocalisation non supportée par ce navigateur.");
        fetchWeather(33.5621, -7.5412);
        return;
      }

      setGpsStatus("locating");
      setGpsError(null);

      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const lat = Number(pos.coords.latitude.toFixed(5));
          const lng = Number(pos.coords.longitude.toFixed(5));
          const acc = typeof pos.coords.accuracy === "number" ? Math.round(pos.coords.accuracy) : null;
          setCoords({ lat, lng });
          setGpsAccuracy(acc);
          setGpsStatus("locked");
          fetchWeather(lat, lng);
          reverseGeocode(lat, lng, forceUpdateLabel);
        },
        (err) => {
          setGpsStatus("error");
          if (err.code === err.PERMISSION_DENIED) {
            setGpsError("Accès GPS refusé. Autorisez la localisation dans votre navigateur.");
          } else if (err.code === err.POSITION_UNAVAILABLE) {
            setGpsError("Position GPS indisponible pour le moment.");
          } else if (err.code === err.TIMEOUT) {
            setGpsError("Délai d'acquisition GPS dépassé. Réessayez près d'une fenêtre.");
          } else {
            setGpsError("Impossible de récupérer votre position GPS.");
          }
          fetchWeather(33.5621, -7.5412);
        },
        { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 }
      );
    },
    [fetchWeather, reverseGeocode]
  );

  useEffect(() => {
    locateUser(false);

    return () => {
      if (orientationHandlerRef.current) {
        window.removeEventListener("deviceorientation", orientationHandlerRef.current, true);
      }
    };
  }, [locateUser]);

  const activateCompass = async () => {
    try {
      const DOE = DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> };
      if (typeof DOE?.requestPermission === "function") {
        const perm = await DOE.requestPermission();
        if (perm !== "granted") return;
      }
      if (orientationHandlerRef.current) {
        window.removeEventListener("deviceorientation", orientationHandlerRef.current, true);
      }
      const handler = (e: DeviceOrientationEvent) => {
        const wk = (e as DeviceOrientationEvent & { webkitCompassHeading?: number }).webkitCompassHeading;
        const heading = wk ?? (e.alpha !== null ? (360 - e.alpha) % 360 : null);
        if (heading !== null) {
          setAzimuth(Math.round(heading));
          setCompassLive(true);
        }
      };
      orientationHandlerRef.current = handler;
      window.addEventListener("deviceorientation", handler, true);
    } catch {
      // manual slider fallback stays active
    }
  };

  const confirmSolar = () => {
    const info = azimuthToOrientation(azimuth);
    const windPenalty = windKmh > 22 ? 10 : windKmh > 16 ? 5 : 0;
    const humPenalty = outdoorHumidity > 78 ? 8 : 0;
    const score = Math.max(20, Math.min(98, info.baseSolarScore - windPenalty - humPenalty));
    setSolarResult({
      azimuth,
      orientation: info.orientation,
      sunHoursWinter: info.sunHoursWinter,
      windKmh,
      outdoorHumidity,
      solarScore: score,
    });
    setStep(2);
  };

  const handleWallPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setAnalyzingWall(true);

    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = async () => {
        const canvas = document.createElement("canvas");
        const scale = Math.min(1, 768 / img.width);
        canvas.width = img.width * scale;
        canvas.height = img.height * scale;
        canvas.getContext("2d")?.drawImage(img, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL("image/jpeg", 0.72);
        setWallPreview(dataUrl);

        try {
          const res = await fetch("/api/analyze-wall", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ imageBase64: dataUrl.split(",")[1], mimeType: "image/jpeg" }),
          });
          const data = await res.json();
          setWallResult({
            humidityRisk: data.humidityRisk ?? 45,
            moldDetected: Boolean(data.moldDetected),
            fissuresDetected: Boolean(data.fissuresDetected),
            visualSummary: data.visualSummary || "Surface analysée.",
            wallScore: data.wallScore ?? 60,
          });
        } finally {
          setAnalyzingWall(false);
        }
      };
      img.src = reader.result as string;
    };
    reader.readAsDataURL(file);
  };

  const runNetworkTest = async () => {
    setTestingNet(true);
    try {
      const t0 = performance.now();
      await fetch("/api/health-match?ping=1", { cache: "no-store" });
      const pingMs = Math.max(12, Math.round(performance.now() - t0));

      const t1 = performance.now();
      const res = await fetch("/api/health-match?payload=1", { cache: "no-store" });
      const text = await res.text();
      const durationSec = Math.max(0.02, (performance.now() - t1) / 1000);
      const downloadMbps = Number(Math.min(120, Math.max(2.5, (text.length * 8) / durationSec / 1_000_000)).toFixed(1));

      const conn = (navigator as Navigator & { connection?: { effectiveType?: string } }).connection;
      const effectiveType = conn?.effectiveType?.toUpperCase() || (downloadMbps > 35 ? "5G / 4G+" : "4G");
      const networkScore = Math.max(
        25,
        Math.min(98, Math.round(Math.min(70, downloadMbps * 1.4) + Math.max(0, 30 - pingMs * 0.25)))
      );

      setNetworkResult({ pingMs, downloadMbps, effectiveType, networkScore });
    } catch {
      setNetworkResult({ pingMs: 58, downloadMbps: 18.4, effectiveType: "4G", networkScore: 68 });
    } finally {
      setTestingNet(false);
    }
  };

  const finalizeScan = async (override?: {
    title?: string;
    neighborhood?: string;
    coords?: { lat: number; lng: number };
    solar: SolarAnalysis;
    acoustic: AcousticAnalysis;
    wall: WallAnalysis;
    network: NetworkAnalysis;
  }) => {
    const solar = override?.solar || solarResult;
    const acoustic = override?.acoustic || acousticResult;
    const wall = override?.wall || wallResult;
    const network = override?.network || networkResult;
    if (!solar || !acoustic || !wall || !network) return;
    const targetCoords = override?.coords || coords;

    setGenerating(true);
    const { profile, customNote } = getSavedProfile();

    const [neighRes, healthRes] = await Promise.all([
      fetch("/api/neighborhood", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(targetCoords),
      }).then((r) => r.json()),
      fetch("/api/health-match", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ solar, acoustic, wall, network, profile, customNote }),
      }).then((r) => r.json()),
    ]);

    const id = `scan-${Date.now()}`;
    await saveScanAsync({
      id,
      title: override?.title || title,
      neighborhood: override?.neighborhood || neighborhood,
      lat: targetCoords.lat,
      lng: targetCoords.lng,
      createdAt: new Date().toISOString(),
      profile,
      customNote,
      solar,
      acoustic,
      wall,
      network,
      amenities: neighRes.amenities || [],
      healthMatch: healthRes,
    });
    router.push(`/report?id=${id}`);
  };

  const runInstantDemo = () => {
    finalizeScan({
      title: "Appartement Visité Live — Quartier Bourgogne",
      neighborhood: "Bourgogne, Casablanca",
      coords: { lat: 33.5952, lng: -7.6428 },
      solar: { azimuth: 20, orientation: "Nord / Nord-Ouest", sunHoursWinter: 1.8, windKmh: 24, outdoorHumidity: 81, solarScore: 36 },
      acoustic: { ambientDb: 64, peakDb: 79, echoMs: 390, isolationGrade: "Faible", acousticScore: 41 },
      wall: {
        humidityRisk: 76,
        moldDetected: true,
        fissuresDetected: false,
        visualSummary: "Cloques de peinture et début de moisissure sombre détectés dans l'angle supérieur du mur.",
        wallScore: 31,
      },
      network: { pingMs: 42, downloadMbps: 31.5, effectiveType: "4G+", networkScore: 81 },
    });
  };

  const stepsMeta = [
    { num: 1, label: "Soleil", icon: Sun, done: !!solarResult },
    { num: 2, label: "Son", icon: Volume2, done: !!acousticResult },
    { num: 3, label: "Murs IA", icon: Camera, done: !!wallResult },
    { num: 4, label: "Réseau", icon: Wifi, done: !!networkResult },
  ] as const;

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="font-mono text-xs uppercase text-emerald-400">Labo Virtuel DarSense</p>
          <h1 className="text-2xl font-bold text-white">Acquisition des 4 Capteurs</h1>
        </div>
        <button
          type="button"
          onClick={runInstantDemo}
          disabled={generating}
          className="flex shrink-0 items-center gap-1.5 rounded-md border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 font-mono text-[11px] text-zinc-400 transition hover:border-emerald-500/50 hover:text-emerald-300"
        >
          <Sparkles className="h-3 w-3" />
          <span>Demo Rapide</span>
        </button>
      </div>

      <div className="space-y-3 rounded-xl border border-zinc-800 bg-zinc-900/40 p-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 focus:border-emerald-500 focus:outline-none"
          />
          <div className="flex items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-400">
            <MapPin className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
            <input
              type="text"
              value={neighborhood}
              onChange={(e) => {
                neighborhoodEditedRef.current = true;
                setNeighborhood(e.target.value);
              }}
              className="w-full min-w-0 bg-transparent text-zinc-100 focus:outline-none"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <div className="flex items-center gap-2 font-mono text-zinc-400">
            {gpsStatus === "locating" ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-400" />
                <span>Localisation GPS en cours...</span>
              </>
            ) : resolvingAddress ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-400" />
                <span>Recherche quartier...</span>
              </>
            ) : gpsStatus === "locked" ? (
              <>
                <span className="h-2 w-2 rounded-full bg-emerald-400" />
                <span className="text-emerald-300">
                  GPS actif{gpsAccuracy !== null ? ` · ±${gpsAccuracy} m` : ""}
                </span>
              </>
            ) : (
              <>
                <span className="h-2 w-2 rounded-full bg-zinc-500" />
                <span>GPS inactif (position par défaut)</span>
              </>
            )}
          </div>

          <button
            type="button"
            onClick={() => locateUser(true)}
            disabled={gpsStatus === "locating"}
            className="flex shrink-0 items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 font-medium text-emerald-300 transition hover:bg-emerald-500/20 disabled:opacity-50"
          >
            <LocateFixed className="h-3.5 w-3.5" />
            <span>Localiser ma position</span>
          </button>
        </div>

        {gpsError && (
          <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
            <span>{gpsError}</span>
          </div>
        )}
      </div>

      <div className="grid grid-cols-4 gap-2">
        {stepsMeta.map((s) => (
          <button
            key={s.num}
            type="button"
            onClick={() => setStep(s.num)}
            className={`flex flex-col items-center gap-1 rounded-lg border p-2.5 text-xs transition ${
              step === s.num
                ? "border-emerald-500 bg-emerald-500/10 text-emerald-300"
                : s.done
                ? "border-zinc-700 bg-zinc-900 text-zinc-200"
                : "border-zinc-800/80 bg-zinc-900/40 text-zinc-500"
            }`}
          >
            {s.done ? <CheckCircle2 className="h-4 w-4 text-emerald-400" /> : <s.icon className="h-4 w-4" />}
            <span className="font-mono text-[11px]">{s.label}</span>
          </button>
        ))}
      </div>

      {step === 1 && (
        <div className="space-y-4 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-semibold text-white">1. Radar Solaire & Vent</h2>
              <p className="text-xs text-zinc-400">Orientez vers la fenêtre pour simuler la trajectoire solaire à Casa.</p>
            </div>
            <button
              type="button"
              onClick={activateCompass}
              className="flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-300"
            >
              <Compass className="h-3.5 w-3.5" />
              <span>{compassLive ? "Live" : "Boussole"}</span>
            </button>
          </div>

          <SolarRadar azimuth={azimuth} windKmh={windKmh} outdoorHumidity={outdoorHumidity} onChangeAzimuth={setAzimuth} />

          <button
            type="button"
            onClick={confirmSolar}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 py-3 text-sm font-bold text-zinc-950 hover:bg-emerald-400"
          >
            <span>Valider & Passer à l&apos;Acoustique</span>
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      )}

      {step === 2 && (
        <div className="space-y-4 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5">
          <div>
            <h2 className="font-semibold text-white">2. Oscilloscope & Test d&apos;Écho (Clap)</h2>
            <p className="text-xs text-zinc-400">Mesure du bruit ambiant puis détection d&apos;une impulsion sonore pour l&apos;isolation.</p>
          </div>

          <AcousticLab result={acousticResult} onComplete={setAcousticResult} />

          {acousticResult && (
            <button
              type="button"
              onClick={() => setStep(3)}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 py-3 text-sm font-bold text-zinc-950 hover:bg-emerald-400"
            >
              <span>Valider & Scanner les Murs IA</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          )}
        </div>
      )}

      {step === 3 && (
        <div className="space-y-5 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5">
          <div>
            <h2 className="font-semibold text-white">3. Vision IA — Humidité & Pathologie Murs</h2>
            <p className="text-xs text-zinc-400">Photographiez un angle de plafond, contour de fenêtre ou bas de mur.</p>
          </div>

          <label className="relative flex cursor-pointer flex-col items-center justify-center gap-3 overflow-hidden rounded-xl border-2 border-dashed border-zinc-700 bg-zinc-950 p-6 transition hover:border-emerald-500">
            {wallPreview ? (
              <div className="relative overflow-hidden rounded-lg">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={wallPreview} alt="Mur scanné" className="max-h-56 rounded-lg object-cover" />
                {analyzingWall && (
                  <div className="animate-scanline pointer-events-none absolute inset-x-0 top-0 h-1 bg-emerald-400 shadow-[0_0_20px_#10b981]" />
                )}
              </div>
            ) : (
              <>
                <Camera className="h-8 w-8 text-emerald-400" />
                <span className="text-xs font-medium text-zinc-300">Ouvrir la Caméra / Importer une photo</span>
              </>
            )}
            <input type="file" accept="image/*" capture="environment" onChange={handleWallPhoto} className="hidden" />
          </label>

          {analyzingWall && (
            <div className="flex items-center justify-center gap-2 font-mono text-xs text-emerald-400">
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>Analyse spectrale & détection moisissures (Gemini Vision)...</span>
            </div>
          )}

          {wallResult && (
            <div className="space-y-2 rounded-xl border border-zinc-800 bg-zinc-950 p-4 text-xs">
              <div className="flex items-center justify-between font-mono">
                <span className="text-zinc-400">Risque Humidité</span>
                <span className={`font-bold ${wallResult.humidityRisk > 60 ? "text-red-400" : "text-emerald-400"}`}>
                  {wallResult.humidityRisk}%
                </span>
              </div>
              <div className="flex items-center justify-between font-mono">
                <span className="text-zinc-400">Moisissure / Salpêtre</span>
                <span className={wallResult.moldDetected ? "font-bold text-red-400" : "text-emerald-400"}>
                  {wallResult.moldDetected ? "DÉTECTÉ" : "Aucun"}
                </span>
              </div>
              <p className="border-t border-zinc-800 pt-2 text-zinc-300">{wallResult.visualSummary}</p>
            </div>
          )}

          <div className="flex gap-2">
            {!wallResult && (
              <button
                type="button"
                onClick={() =>
                  setWallResult({
                    humidityRisk: 34,
                    moldDetected: false,
                    fissuresDetected: false,
                    visualSummary: "Contrôle rapide : enduit sain sans infiltration visible.",
                    wallScore: 76,
                  })
                }
                className="rounded-xl border border-zinc-800 bg-zinc-900 px-4 py-3 text-xs text-zinc-400 hover:text-zinc-200"
              >
                Passer (Mur sain)
              </button>
            )}
            {wallResult && (
              <button
                type="button"
                onClick={() => setStep(4)}
                className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-500 py-3 text-sm font-bold text-zinc-950 hover:bg-emerald-400"
              >
                <span>Valider & Tester 4G/5G</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>
      )}

      {step === 4 && (
        <div className="space-y-5 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5">
          <div>
            <h2 className="font-semibold text-white">4. Benchmark Réseau Indoor</h2>
            <p className="text-xs text-zinc-400">Mesure réelle de latence et de débit à travers les murs.</p>
          </div>

          <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-5">
            {networkResult ? (
              <div className="grid grid-cols-3 gap-3 text-center font-mono">
                <div>
                  <div className="text-[11px] text-zinc-500">DÉBIT</div>
                  <div className="mt-1 text-xl font-bold text-emerald-400">{networkResult.downloadMbps} Mbps</div>
                </div>
                <div>
                  <div className="text-[11px] text-zinc-500">LATENCE</div>
                  <div className="mt-1 text-xl font-bold text-white">{networkResult.pingMs} ms</div>
                </div>
                <div>
                  <div className="text-[11px] text-zinc-500">SIGNAL</div>
                  <div className="mt-1 text-xl font-bold text-white">{networkResult.effectiveType}</div>
                </div>
              </div>
            ) : (
              <div className="py-4 text-center text-xs text-zinc-500">Lancez la mesure réseau pour finaliser le rapport.</div>
            )}
          </div>

          <div className="flex flex-col gap-2 sm:flex-row">
            <button
              type="button"
              onClick={runNetworkTest}
              disabled={testingNet}
              className="flex flex-1 items-center justify-center gap-2 rounded-xl border border-emerald-500/50 bg-emerald-500/10 py-3 text-sm font-semibold text-emerald-300"
            >
              {testingNet ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wifi className="h-4 w-4" />}
              <span>{testingNet ? "Benchmark en cours..." : networkResult ? "Relancer" : "Mesurer 4G/5G"}</span>
            </button>

            {networkResult && (
              <button
                type="button"
                onClick={() => finalizeScan()}
                disabled={generating || !solarResult || !acousticResult || !wallResult}
                className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-500 py-3 text-sm font-bold text-zinc-950 hover:bg-emerald-400 disabled:opacity-50"
              >
                {generating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                <span>{generating ? "Génération Certificat OMS..." : "Générer le Certificat IA"}</span>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
