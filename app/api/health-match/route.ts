import { NextResponse } from "next/server";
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

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  if (searchParams.get("payload") === "1") {
    const payload = "DARSENSE_SPEEDTEST_BLOCK_".repeat(4000);
    return NextResponse.json(
      { ok: true, bytes: payload.length, payload },
      { headers: { "Cache-Control": "no-store" } }
    );
  }
  return NextResponse.json({ ok: true, ts: Date.now() }, { headers: { "Cache-Control": "no-store" } });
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
  if (!apiKey) {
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

  try {
    const prompt = `Tu es un expert en santé environnementale du logement au Maroc (toutes villes : Casablanca, Safi, Rabat, Marrakech, Tanger, etc.), basé strictement sur les lignes directrices de l'OMS (WHO Housing & Health Guidelines : humidité idéale 40-60%, bruit nocturne <45 dB).
Tu ne fais PAS de diagnostic médical : tu évalues la compatibilité du logement avec des sensibilités connues.

Mesures réelles du logement :
- Orientation & Soleil : ${solar.orientation}, ${solar.sunHoursWinter}h soleil/jour en hiver, vent ${solar.windKmh} km/h, humidité extérieure ${solar.outdoorHumidity}% (Score solaire: ${solar.solarScore}/100)
- Acoustique : ${acoustic.ambientDb} dB ambiant (pic ${acoustic.peakDb} dB), réverbération ${acoustic.echoMs} ms, isolation ${acoustic.isolationGrade} (Score: ${acoustic.acousticScore}/100)
- Murs & Plafonds (Vision IA) : Risque humidité ${wall.humidityRisk}%${
      wall.humidityRange ? ` (fourchette calibrée ${wall.humidityRange[0]}–${wall.humidityRange[1]}%)` : ""
    }, moisissure=${wall.moldDetected}, fissures=${wall.fissuresDetected}, note="${wall.visualSummary}" (Score: ${wall.wallScore}/100)
- Réseau Indoor : ${network.downloadMbps} Mbps, ping ${network.pingMs} ms (Score: ${network.networkScore}/100)
- Profil choisi : ${safeProfile}
- Commodités réelles du quartier (OpenStreetMap) : ${amenitiesSummary}
- Points forts réels du quartier : ${strengthsSummary}
- Manques / faiblesses réels du quartier : ${weaknessesSummary}
- Précision utilisateur (Darija/FR) : ${customNote || "Aucune"}

RÈGLE ANTI-HALLUCINATION QUARTIER :
- N'invente JAMAIS une commodité absente (ne mentionne jamais de tramway, parc, école ou pharmacie s'ils ne figurent pas dans les données OpenStreetMap ci-dessus).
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
      "reason": "1 phrase reliant une mesure chiffrée du logement au seuil OMS."
    },
    {
      "condition": "Rhumatisme & Articulations (الروماتيزم)",
      "status": "safe" | "warning" | "danger",
      "badgeText": "Compatible" | "Vigilance" | "Déconseillé",
      "reason": "1 phrase chiffrée."
    },
    {
      "condition": "Sommeil, Migraine & Télétravail (الهدوء)",
      "status": "safe" | "warning" | "danger",
      "badgeText": "Compatible" | "Vigilance" | "Déconseillé",
      "reason": "1 phrase chiffrée."
    },
    {
      "condition": "Connectivité Indoor 4G/5G (الريزو)",
      "status": "safe" | "warning" | "danger",
      "badgeText": "Optimal" | "Correct" | "Signal Faible",
      "reason": "1 phrase chiffrée."
    }
  ],
  "negotiationTip": "Conseil concret en MAD pour négocier le loyer ou exiger une réparation, tenant compte des défauts intérieurs et des manques réels du quartier."
}`;

    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${apiKey}`,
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
