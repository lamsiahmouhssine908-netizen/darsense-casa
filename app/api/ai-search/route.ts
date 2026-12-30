import { NextResponse } from "next/server";
import { computeDeterministicHealthMatch, HealthProfileId, PropertyScan } from "@/lib/types";

const VALID_PROFILES: HealthProfileId[] = ["standard", "asthma", "rheumatism", "telework"];

const CASA_NEIGHBORHOODS: { name: string; aliases: string[] }[] = [
  { name: "Marina", aliases: ["marina", "المارينا", "مارينا"] },
  { name: "Maârif", aliases: ["maarif", "maârif", "المعاريف", "معاريف"] },
  { name: "Bourgogne", aliases: ["bourgogne", "بوركون"] },
  { name: "Anfa", aliases: ["anfa", "أنفا"] },
  { name: "Aïn Diab", aliases: ["ain diab", "aïn diab", "عين الذئاب", "عين الدياب", "corniche"] },
  { name: "Gauthier", aliases: ["gauthier", "غوتييه"] },
  { name: "Racine", aliases: ["racine", "راسين"] },
  { name: "Californie", aliases: ["californie", "كاليفورنيا"] },
  { name: "Oasis", aliases: ["oasis", "الوازيس"] },
  { name: "Ben M'Sick", aliases: ["ben m'sick", "ben msick", "benmsick", "fsbm", "بن مسيك"] },
  { name: "Sidi Othmane", aliases: ["sidi othmane", "سيدي عثمان"] },
  { name: "Sidi Maârouf", aliases: ["sidi maarouf", "sidi maârouf", "سيدي معروف"] },
  { name: "Hay Hassani", aliases: ["hay hassani", "الحي الحسني"] },
  { name: "Oulfa", aliases: ["oulfa", "الألفة"] },
  { name: "Palmier", aliases: ["palmier", "بالميي"] },
  { name: "Mers Sultan", aliases: ["mers sultan", "مرس السلطان"] },
  { name: "Bouskoura", aliases: ["bouskoura", "بوسكورة"] },
  { name: "Dar Bouazza", aliases: ["dar bouazza", "دار بوعزة"] },
  { name: "Aïn Sebaâ", aliases: ["ain sebaa", "aïn sebaâ", "عين السبع"] },
  { name: "Belvédère", aliases: ["belvedere", "belvédère"] },
  { name: "Roches Noires", aliases: ["roches noires", "الصخور السوداء"] },
  { name: "CIL", aliases: [" cil ", "quartier cil"] },
  { name: "Beauséjour", aliases: ["beausejour", "beauséjour"] },
];

function normalizeText(input: string): string {
  return input
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function detectExplicitHealthProfile(query: string): {
  profile: HealthProfileId;
  hasHealthIntent: boolean;
} {
  const q = normalizeText(query);

  if (
    /(asthm|allerg|di9a|diqa|rabw|humidit|ghmoul|moisiss|respirat|ضيق|ربو|حساسي|رطوب|غمول)/.test(q)
  ) {
    return { profile: "asthma", hasHealthIntent: true };
  }
  if (/(rhum|articul|froid|broud|baroud|رومات|برود|مفاصل)/.test(q)) {
    return { profile: "rheumatism", hasHealthIntent: true };
  }
  if (/(teletravail|telework|bruit|calme|silenc|sadaa|5g|fibre|wifi|صداع|هدوء|خدم)/.test(q)) {
    return { profile: "telework", hasHealthIntent: true };
  }

  return { profile: "standard", hasHealthIntent: false };
}

function detectRequestedNeighborhood(
  query: string,
  scans: PropertyScan[]
): { requested: string | null; hasMatch: boolean } {
  const qNorm = ` ${normalizeText(query)} `;

  for (const area of CASA_NEIGHBORHOODS) {
    const matched = area.aliases.some((alias) => qNorm.includes(normalizeText(alias)));
    if (matched) {
      const hasMatch = scans.some((s) => {
        const hay = normalizeText(`${s.neighborhood} ${s.title}`);
        return area.aliases.some((alias) => hay.includes(normalizeText(alias.trim())));
      });
      return { requested: area.name, hasMatch };
    }
  }

  return { requested: null, hasMatch: true };
}

function formatHumidityNote(humidityRisk: number): string {
  if (humidityRisk < 25) {
    return `faible risque d'humidité murale (${humidityRisk}%)`;
  }
  if (humidityRisk <= 50) {
    return `risque d'humidité murale modéré (${humidityRisk}%, à surveiller et bien ventiler)`;
  }
  return `risque d'humidité murale élevé (${humidityRisk}%, déconseillé pour l'asthme et les rhumatismes)`;
}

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

  const { profile: detectedProfile, hasHealthIntent } = detectExplicitHealthProfile(query);
  const { requested: requestedNeighborhood, hasMatch: hasNeighborhoodMatch } =
    detectRequestedNeighborhood(query, scans);

  const buildFallback = () => {
    const ranked = [...scans]
      .map((s) => ({
        scan: s,
        score: computeDeterministicHealthMatch(s.solar, s.acoustic, s.wall, s.network, detectedProfile)
          .personalMatchScore,
      }))
      .sort((a, b) => b.score - a.score);

    const top = ranked[0]?.scan;
    let explanation = top
      ? `Meilleur choix actuel : ${top.neighborhood} (${top.acoustic.ambientDb} dB, ${formatHumidityNote(
          top.wall.humidityRisk
        )}).`
      : "Aucun logement scanné disponible pour le moment.";

    if (requestedNeighborhood && !hasNeighborhoodMatch && top) {
      explanation = `Aucun logement scanné à ${requestedNeighborhood} pour le moment. Voici l'alternative la plus proche : ${top.neighborhood} (${top.acoustic.ambientDb} dB, ${formatHumidityNote(
        top.wall.humidityRisk
      )}).`;
    }

    return {
      profile: detectedProfile,
      explanation,
      recommendedIds: ranked.map((item) => item.scan.id),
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
      wallHumidityRisk: s.wall.humidityRisk,
      outdoorCoastalHumidity: s.solar.outdoorHumidity,
      mold: s.wall.moldDetected,
      noiseDb: s.acoustic.ambientDb,
      sunHoursWinter: s.solar.sunHoursWinter,
      networkMbps: s.network.downloadMbps,
    }));

    const missingNeighborhoodRule =
      requestedNeighborhood && !hasNeighborhoodMatch
        ? `OBLIGATOIRE : Aucun logement de la liste n'est situé à "${requestedNeighborhood}". Tu DOIS commencer "explanation" par : "Aucun logement scanné à ${requestedNeighborhood} pour le moment. Voici l'alternative la plus proche : ..."`
        : "Si le quartier demandé n'existe pas dans la liste, indique-le honnêtement avant de proposer l'alternative la plus proche.";

    const profileRule = hasHealthIntent
      ? `L'utilisateur a mentionné un besoin de santé/confort précis : choisis le profil le plus adapté parmi "standard", "asthma", "rheumatism", "telework".`
      : `OBLIGATOIRE : L'utilisateur n'a mentionné aucune pathologie ni contrainte médicale. Tu DOIS renvoyer "profile": "standard" (ne force JAMAIS "asthma").`;

    const prompt = `Tu es le moteur de recherche immobilière HomeInspector à Casablanca.
Demande utilisateur (Darija/FR/Arabe) : "${query}"
Logements scannés disponibles : ${JSON.stringify(compactScans)}

RÈGLES STRICTES :
1. ${profileRule}
2. ${missingNeighborhoodRule}
3. HONNÊTETÉ MÉDICALE OMS :
   - Distingue toujours le "risque d'humidité murale" (wallHumidityRisk) de l'"humidité ambiante côtière" (outdoorCoastalHumidity).
   - Ne décris JAMAIS un risque d'humidité murale >= 40% comme "idéal" ou "optimal" pour la santé respiratoire.
   - Seuils obligatoires : < 25% = faible risque ; 25% à 50% = risque modéré à surveiller et bien ventiler ; > 50% = risque élevé déconseillé pour l'asthme et les rhumatismes.
4. Rédige "explanation" en 1 à 2 phrases claires, 100% en français naturel, avec les chiffres exacts du logement #1.

Renvoie UNIQUEMENT un JSON valide :
{
  "profile": "standard" | "asthma" | "rheumatism" | "telework",
  "explanation": "Explication honnête en français avec chiffres",
  "recommendedIds": ["id1", "id2", ...]
}`;

    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${process.env.GEMINI_MODEL || "gemini-2.5-flash"}:generateContent?key=${apiKey}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { responseMimeType: "application/json", temperature: 0.15 },
        }),
        signal: AbortSignal.timeout(12000),
      }
    );

    if (!res.ok) throw new Error("Gemini Search failed");
    const data = await res.json();
    const parsed = JSON.parse(data.candidates?.[0]?.content?.parts?.[0]?.text);

    // Strictly prevent auto-forcing asthma/other health profiles when no health need was stated
    const safeProfile: HealthProfileId = !hasHealthIntent
      ? "standard"
      : VALID_PROFILES.includes(parsed?.profile)
      ? parsed.profile
      : detectedProfile;

    let explanation =
      typeof parsed?.explanation === "string" && parsed.explanation.trim().length > 0
        ? parsed.explanation.trim()
        : buildFallback().explanation;

    // Guarantee transparent disclosure if requested neighborhood has no scan
    if (
      requestedNeighborhood &&
      !hasNeighborhoodMatch &&
      !normalizeText(explanation).includes("aucun logement")
    ) {
      explanation = `Aucun logement scanné à ${requestedNeighborhood} pour le moment. Voici l'alternative la plus proche : ${explanation}`;
    }

    const recommendedIds: string[] = Array.isArray(parsed?.recommendedIds)
      ? parsed.recommendedIds
      : buildFallback().recommendedIds;

    return NextResponse.json({
      profile: safeProfile,
      explanation,
      recommendedIds,
      engine: "gemini",
    });
  } catch {
    return NextResponse.json(buildFallback());
  }
}
