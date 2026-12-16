import { NextResponse } from "next/server";
import { computeDeterministicHealthMatch, HealthProfileId, PropertyScan } from "@/lib/types";

const VALID_PROFILES: HealthProfileId[] = ["standard", "asthma", "rheumatism", "telework"];

export async function POST(req: Request) {
  let query = "";
  let scans: PropertyScan[] = [];

  try {
    const body = (await req.json()) as { query?: string; scans?: PropertyScan[] };
    query = typeof body?.query === "string" ? body.query : "";
    scans = Array.isArray(body?.scans) ? body.scans : [];
  } catch {
    return NextResponse.json({ error: "Corps JSON invalide" }, { status: 400 });
  }

  const q = query.toLowerCase();
  let detectedProfile: HealthProfileId = "standard";
  if (q.includes("ضيق") || q.includes("ربو") || q.includes("asthm") || q.includes("رطوب") || q.includes("غمول")) {
    detectedProfile = "asthma";
  } else if (q.includes("رومات") || q.includes("شمس") || q.includes("برود") || q.includes("rhum")) {
    detectedProfile = "rheumatism";
  } else if (q.includes("صداع") || q.includes("هدوء") || q.includes("خدم") || q.includes("5g") || q.includes("bruit")) {
    detectedProfile = "telework";
  }

  const buildFallback = () => {
    const sortedIds = [...scans]
      .map((s) => ({
        id: s.id,
        score: computeDeterministicHealthMatch(s.solar, s.acoustic, s.wall, s.network, detectedProfile).personalMatchScore,
      }))
      .sort((a, b) => b.score - a.score)
      .map((item) => item.id);

    return {
      profile: detectedProfile,
      explanation: `Classement optimisé pour le profil "${detectedProfile}" selon les seuils OMS.`,
      recommendedIds: sortedIds,
      engine: "oms-fallback" as const,
    };
  };

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || !query.trim() || scans.length === 0) {
    return NextResponse.json(buildFallback());
  }

  try {
    const compactScans = scans.map((s) => ({
      id: s.id,
      title: s.title,
      neighborhood: s.neighborhood,
      humidityRisk: s.wall.humidityRisk,
      mold: s.wall.moldDetected,
      noiseDb: s.acoustic.ambientDb,
      sunHoursWinter: s.solar.sunHoursWinter,
      networkMbps: s.network.downloadMbps,
    }));

    const prompt = `Tu es le moteur de recommandation immobilière santé DarSense à Casablanca.
Demande utilisateur (Darija/FR/Arabe) : "${query}"
Logements scannés disponibles : ${JSON.stringify(compactScans)}

Trie les IDs du plus compatible au moins compatible pour la santé décrite, choisis le profil correspondant, et explique en 1 phrase claire pourquoi le #1 est le meilleur choix.
Renvoie UNIQUEMENT un JSON valide :
{
  "profile": "standard" | "asthma" | "rheumatism" | "telework",
  "explanation": "1 phrase expliquant la recommandation #1 avec chiffres",
  "recommendedIds": ["id1", "id2", ...]
}`;

    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${apiKey}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { responseMimeType: "application/json", temperature: 0.2 },
        }),
        signal: AbortSignal.timeout(12000),
      }
    );

    if (!res.ok) throw new Error("Gemini Search failed");
    const data = await res.json();
    const parsed = JSON.parse(data.candidates?.[0]?.content?.parts?.[0]?.text);
    const safeProfile: HealthProfileId = VALID_PROFILES.includes(parsed?.profile)
      ? parsed.profile
      : detectedProfile;

    return NextResponse.json({
      profile: safeProfile,
      explanation: typeof parsed?.explanation === "string" ? parsed.explanation : buildFallback().explanation,
      recommendedIds: Array.isArray(parsed?.recommendedIds) ? parsed.recommendedIds : buildFallback().recommendedIds,
      engine: "gemini",
    });
  } catch {
    return NextResponse.json(buildFallback());
  }
}
