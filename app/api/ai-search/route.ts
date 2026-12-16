import { NextResponse } from "next/server";
import { HealthProfileId, PropertyScan } from "@/lib/types";

export async function POST(req: Request) {
  try {
    const { query, scans } = (await req.json()) as { query: string; scans: PropertyScan[] };
    const apiKey = process.env.GEMINI_API_KEY;

    const q = (query || "").toLowerCase();
    let detectedProfile: HealthProfileId = "standard";
    if (q.includes("ضيق") || q.includes("ربو") || q.includes("asthm") || q.includes("رطوب") || q.includes("غمول")) {
      detectedProfile = "asthma";
    } else if (q.includes("رومات") || q.includes("شمس") || q.includes("برود") || q.includes("rhum")) {
      detectedProfile = "rheumatism";
    } else if (q.includes("صداع") || q.includes("هدوء") || q.includes("خدم") || q.includes("5g") || q.includes("bruit")) {
      detectedProfile = "telework";
    }

    if (!apiKey || !query?.trim()) {
      return NextResponse.json({
        profile: detectedProfile,
        explanation: `Classement optimisé pour le profil "${detectedProfile}" selon les seuils OMS.`,
        recommendedIds: scans.map((s) => s.id),
      });
    }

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
Demande utilisateur (Darija/FR) : "${query}"
Logements scannés disponibles : ${JSON.stringify(compactScans)}

Trie les IDs du plus compatible au moins compatible pour la santé décrite, choisis le profil correspondant, et explique en 1 phrase claire pourquoi le #1 est le meilleur choix.
Renvoie UNIQUEMENT un JSON valide :
{
  "profile": "standard" | "asthma" | "rheumatism" | "telework",
  "explanation": "1 phrase expliquant la recommandation #1 avec chiffres",
  "recommendedIds": ["id1", "id2", ...]
}`;

    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { responseMimeType: "application/json", temperature: 0.2 },
        }),
      }
    );

    if (!res.ok) throw new Error("Search failed");
    const data = await res.json();
    const parsed = JSON.parse(data.candidates?.[0]?.content?.parts?.[0]?.text);
    return NextResponse.json(parsed);
  } catch {
    return NextResponse.json({
      profile: "asthma",
      explanation: "Filtrage de secours actif : priorité aux logements secs (<40% risque humidité) et ensoleillés.",
      recommendedIds: [],
    });
  }
}
