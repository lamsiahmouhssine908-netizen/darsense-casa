import { NextResponse } from "next/server";
import { invokeModelArtsJsonPrompt, isModelArtsLlmConfigured } from "@/lib/huawei/modelarts";
import {
  AcousticAnalysis,
  AmenityItem,
  computeDeterministicHealthMatch,
  HealthProfileId,
  NeighborhoodInsights,
  NetworkAnalysis,
  SolarAnalysis,
  WallAnalysis,
} from "@/lib/types";

const MAX_SPEEDTEST_BYTES = 1048576; // 1 MB hard cap
const DEFAULT_SPEEDTEST_BYTES = 524288; // 512 KB

/**
 * Generates high-entropy pseudo-random bytes via xorshift32 so HTTP gzip/brotli
 * compression cannot artificially inflate mobile speedtest results.
 */
function generateUncompressibleBytes(length: number, seed = 0x9e3779b9): Uint8Array {
  const buf = new Uint8Array(length);
  const view = new DataView(buf.buffer);
  let x = seed >>> 0;
  let i = 0;
  const len4 = length & ~3;
  for (; i < len4; i += 4) {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    view.setUint32(i, x >>> 0, true);
  }
  for (; i < length; i++) {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    buf[i] = x & 0xff;
  }
  return buf;
}

// Pre-computed 1 MB uncompressible pool for ultra-low TTFB speedtests
const UNCOMPRESSIBLE_POOL_1MB = generateUncompressibleBytes(MAX_SPEEDTEST_BYTES);

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);

  if (searchParams.get("ping") === "1") {
    return new Response(null, {
      status: 204,
      headers: {
        "Cache-Control": "no-store, no-transform",
      },
    });
  }

  const rawBytesParam = searchParams.get("bytes");
  if (rawBytesParam !== null) {
    const parsed = Number(rawBytesParam);
    const byteLength =
      Number.isFinite(parsed) && parsed > 0
        ? Math.min(MAX_SPEEDTEST_BYTES, Math.max(1024, Math.floor(parsed)))
        : DEFAULT_SPEEDTEST_BYTES;
    const payload = UNCOMPRESSIBLE_POOL_1MB.slice(0, byteLength);

    return new Response(payload, {
      status: 200,
      headers: {
        "Content-Type": "application/octet-stream",
        "Content-Length": String(byteLength),
        "Cache-Control": "no-store, no-transform",
        "Content-Encoding": "identity",
      },
    });
  }

  if (searchParams.get("payload") === "1") {
    const payload = "HOMEINSPECTOR_SPEEDTEST_BLOCK_".repeat(4000);
    return NextResponse.json(
      { ok: true, bytes: payload.length, payload },
      { headers: { "Cache-Control": "no-store" } }
    );
  }

  return NextResponse.json(
    { ok: true, ts: Date.now() },
    { headers: { "Cache-Control": "no-store" } }
  );
}

interface HealthMatchPayload {
  solar: SolarAnalysis;
  acoustic: AcousticAnalysis;
  wall: WallAnalysis;
  network: NetworkAnalysis;
  profile?: HealthProfileId;
  customNote?: string;
  amenities?: AmenityItem[];
  neighborhoodInsights?: NeighborhoodInsights;
}

const CONDENSATION_LABELS: Record<NonNullable<WallAnalysis["condensationRisk"]>, string> = {
  faible: "faible",
  modere: "modéré",
  eleve: "élevé",
};

export async function POST(req: Request) {
  let body: HealthMatchPayload | null = null;
  try {
    body = (await req.json()) as HealthMatchPayload;
  } catch {
    return NextResponse.json({ error: "Corps JSON invalide" }, { status: 400 });
  }

  const { solar, acoustic, wall, network, profile, customNote, amenities, neighborhoodInsights } =
    body;
  const safeProfile: HealthProfileId = profile || "standard";
  const fallback = computeDeterministicHealthMatch(solar, acoustic, wall, network, safeProfile);
  fallback.engine = "oms-fallback";

  const apiKey = process.env.GEMINI_API_KEY;
  const hasModelArts = isModelArtsLlmConfigured();
  if (!hasModelArts && !apiKey) {
    return NextResponse.json(fallback);
  }

  const amenitiesSummary = amenities?.length
    ? amenities
        .slice(0, 8)
        .map((a) => `${a.name} (${a.type}, ${a.distanceM} m)`)
        .join(", ")
    : "Aucune commodité répertoriée à proximité";

  const strengthsSummary = neighborhoodInsights?.strengths?.length
    ? neighborhoodInsights.strengths.join(" | ")
    : "Aucun point fort quartier recensé";

  const weaknessesSummary = neighborhoodInsights?.weaknesses?.length
    ? neighborhoodInsights.weaknesses.join(" | ")
    : "Aucun manque majeur recensé";

  const solarSeasonDetail =
    typeof solar.sunHoursSummer === "number"
      ? `${solar.sunHoursWinter}h/j hiver · ${solar.sunHoursSummer}h/j été${
          typeof solar.sunshineRatioPct === "number"
            ? ` (ensoleillement local ${solar.sunshineRatioPct}%)`
            : ""
        }`
      : `${solar.sunHoursWinter}h soleil/jour en hiver`;

  const airQualitySummary = solar.airQuality
    ? `EU AQI ${solar.airQuality.euAqi} (${solar.airQuality.grade}), PM2.5 ${solar.airQuality.pm25} µg/m³, NO₂ ${solar.airQuality.no2} µg/m³`
    : "Non mesurée (hors ligne)";

  const acousticUnit = acoustic.weighting === "dBA" ? "dBA" : "dB";
  const acousticL90Summary =
    typeof acoustic.l90Db === "number"
      ? `, fond calme L90 ${acoustic.l90Db} ${acousticUnit}`
      : "";

  const psychroSummary =
    typeof wall.dewPointMarginC === "number"
      ? `, point de rosée intérieur ${wall.indoorDewPointC ?? "—"}°C, marge condensation paroi froide ${
          wall.dewPointMarginC >= 0 ? `+${wall.dewPointMarginC}` : wall.dewPointMarginC
        }°C (risque ${wall.condensationRisk ? CONDENSATION_LABELS[wall.condensationRisk] : "inconnu"})`
      : "";

  const jitterSummary =
    typeof network.jitterMs === "number"
      ? `, jitter ${network.jitterMs} ms (${
          network.jitterMs > 25 ? "instable pour visio" : "stable pour visio"
        })`
      : "";

  try {
    const prompt = `Tu es un expert en santé environnementale du logement au Maroc (toutes villes : Casablanca, Safi, Rabat, Marrakech, Tanger, etc.), basé strictement sur les lignes directrices de l'OMS (WHO Housing & Health Guidelines : humidité idéale 40-60%, bruit nocturne <45 dBA, PM2.5 faible).
Tu ne fais PAS de diagnostic médical : tu évalues la compatibilité du logement avec des sensibilités connues.

Mesures scientifiques réelles du logement :
- Orientation & Soleil : ${solar.orientation}, ${solarSeasonDetail}, vent ${solar.windKmh} km/h, humidité extérieure ${solar.outdoorHumidity}% (Score solaire: ${solar.solarScore}/100)
- Qualité de l'air extérieure (Open-Meteo) : ${airQualitySummary}
- Acoustique (IEC 61672) : Leq ${acoustic.leqDb ?? acoustic.ambientDb} ${acousticUnit}${acousticL90Summary}, pic ${acoustic.peakDb} ${acousticUnit}, réverbération RT60 ${acoustic.echoMs} ms, isolation ${acoustic.isolationGrade} (Score: ${acoustic.acousticScore}/100)
- Murs & Psychrométrie (Vision IA + Magnus-Tetens) : Risque humidité ${wall.humidityRisk}%${
      wall.humidityRange ? ` (fourchette calibrée ${wall.humidityRange[0]}–${wall.humidityRange[1]}%)` : ""
    }${psychroSummary}, moisissure=${wall.moldDetected}, fissures=${wall.fissuresDetected}, note="${wall.visualSummary}" (Score: ${wall.wallScore}/100)
- Réseau Indoor (binaire non compressible) : ${network.downloadMbps} Mbps, ping médian ${network.pingMs} ms${jitterSummary} (Score: ${network.networkScore}/100)
- Profil choisi : ${safeProfile}
- Commodités réelles du quartier (OpenStreetMap) : ${amenitiesSummary}
- Points forts réels du quartier : ${strengthsSummary}
- Manques / faiblesses réels du quartier : ${weaknessesSummary}
- Précision utilisateur (Darija/FR) : ${customNote || "Aucune"}

RÈGLES STRICTES :
- N'invente JAMAIS une commodité absente (ne mentionne jamais de tramway, parc, école ou pharmacie s'ils ne figurent pas dans les données OpenStreetMap ci-dessus).
- Intègre les signaux réels pertinents au profil : qualité de l'air (AQI / PM2.5 / NO₂) et marge de condensation pour l'asthme et les rhumatismes ; L90, RT60 et stabilité visio (jitter) pour le télétravail/sommeil.
- Intègre les points forts réels et les manques réels du quartier dans "headlineSummary" et "negotiationTip" lorsque c'est pertinent.

Renvoie UNIQUEMENT un JSON valide avec cette structure exacte :
{
  "globalScore": number (0-100),
  "personalMatchScore": number (0-100 adapté au profil "${safeProfile}" et à la note utilisateur),
  "verdict": "Recommandé" | "Sous conditions" | "Déconseillé",
  "headlineSummary": "1 à 2 phrases directes et percutantes expliquant si ce logement et son quartier conviennent au profil.",
  "conditionAlerts": [
    {
      "condition": "Asthme & Allergies (الربو والحساسية)",
      "status": "safe" | "warning" | "danger",
      "badgeText": "Compatible" | "Vigilance" | "Déconseillé",
      "reason": "1 phrase reliant humidité, marge condensation et/ou qualité de l'air (AQI/PM2.5) au seuil OMS."
    },
    {
      "condition": "Rhumatisme & Articulations (الروماتيزم)",
      "status": "safe" | "warning" | "danger",
      "badgeText": "Compatible" | "Vigilance" | "Déconseillé",
      "reason": "1 phrase chiffrée (soleil hiver/été, condensation, vent)."
    },
    {
      "condition": "Sommeil, Migraine & Télétravail (الهدوء)",
      "status": "safe" | "warning" | "danger",
      "badgeText": "Compatible" | "Vigilance" | "Déconseillé",
      "reason": "1 phrase chiffrée (Leq dBA, fond calme L90, RT60)."
    },
    {
      "condition": "Connectivité Indoor 4G/5G (الريزو)",
      "status": "safe" | "warning" | "danger",
      "badgeText": "Optimal" | "Correct" | "Signal Faible",
      "reason": "1 phrase chiffrée (débit Mbps, ping médian et jitter visio)."
    }
  ],
  "negotiationTip": "Conseil concret en MAD pour négocier le loyer ou exiger une réparation, tenant compte des défauts intérieurs et des manques réels du quartier."
}`;

    if (hasModelArts) {
      const maParsed = await invokeModelArtsJsonPrompt(prompt);
      if (maParsed && typeof maParsed.globalScore === "number") {
        return NextResponse.json({ ...maParsed, usedAI: true, engine: "huawei-modelarts" });
      }
    }
    if (!apiKey) return NextResponse.json(fallback);

    const geminiModel = process.env.GEMINI_MODEL || "gemini-2.5-flash";
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${geminiModel}:generateContent?key=${apiKey}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            responseMimeType: "application/json",
            temperature: 0.25,
          },
        }),
        signal: AbortSignal.timeout(12000),
      }
    );

    if (!res.ok) throw new Error("Gemini Health Match failed");
    const data = await res.json();
    const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text;
    const parsed = JSON.parse(rawText);

    return NextResponse.json({ ...parsed, usedAI: true, engine: "gemini" });
  } catch {
    return NextResponse.json(fallback);
  }
}
