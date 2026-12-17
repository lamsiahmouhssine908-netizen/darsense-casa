import { NextResponse } from "next/server";

interface FrameMetric {
  avgLuma: number;
  darkPatchRatio: number;
  stainRatio: number;
  edgeContrast: number;
}

interface NormalizedFrame {
  data: string;
  mimeType: string;
}

function normalizeFrame(raw: string, defaultMime = "image/jpeg"): NormalizedFrame | null {
  if (typeof raw !== "string" || raw.trim().length < 64) return null;
  const trimmed = raw.trim();
  const match = trimmed.match(/^data:([^;]+);base64,(.+)$/);
  const mimeType = match ? match[1] || defaultMime : defaultMime;
  const data = (match ? match[2] : trimmed).replace(/\s+/g, "");
  if (data.length < 64) return null;

  try {
    const byteLen = Buffer.from(data, "base64").length;
    if (byteLen < 128) return null;
  } catch {
    return null;
  }

  return { mimeType, data };
}

function normalizePercentage(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    const scaled = value > 0 && value <= 1 ? value * 100 : value;
    return Math.round(Math.min(100, Math.max(0, scaled)));
  }

  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const hasPercentSign = trimmed.includes("%");
    const numericMatch = trimmed.replace(",", ".").match(/-?\d+(\.\d+)?/);
    if (!numericMatch) return null;
    const num = Number(numericMatch[0]);
    if (!Number.isFinite(num)) return null;
    const scaled = !hasPercentSign && num > 0 && num <= 1 ? num * 100 : num;
    return Math.round(Math.min(100, Math.max(0, scaled)));
  }

  return null;
}

function analyzeFrameBytesDeterministic(base64Data: string): FrameMetric {
  const buf = Buffer.from(base64Data, "base64");
  const len = buf.length;
  if (len < 64) {
    return { avgLuma: 120, darkPatchRatio: 0.08, stainRatio: 0.06, edgeContrast: 0.25 };
  }

  const start = Math.min(256, Math.floor(len * 0.1));
  const end = Math.max(start + 32, len - 32);
  const step = Math.max(1, Math.floor((end - start) / 1024));

  let sum = 0;
  let count = 0;
  let lowBytes = 0;
  let midWarmBytes = 0;
  let diffSum = 0;
  let prev = buf[start];

  for (let i = start; i < end; i += step) {
    const b = buf[i];
    sum += b;
    count++;
    if (b < 52) lowBytes++;
    if (b >= 90 && b <= 155) midWarmBytes++;
    diffSum += Math.abs(b - prev);
    prev = b;
  }

  const avgByte = count > 0 ? sum / count : 128;
  const avgLuma = Math.round(Math.min(240, Math.max(35, avgByte)));
  const darkPatchRatio = Number(Math.min(0.45, (lowBytes / Math.max(1, count)) * 1.15).toFixed(3));
  const stainRatio = Number(Math.min(0.45, Math.abs(midWarmBytes / Math.max(1, count) - 0.22) * 1.4).toFixed(3));
  const edgeContrast = Number(Math.min(0.95, diffSum / Math.max(1, count * 110)).toFixed(3));

  return { avgLuma, darkPatchRatio, stainRatio, edgeContrast };
}

function buildDeterministic360Fallback(
  frames: NormalizedFrame[],
  clientMetrics?: FrameMetric[]
) {
  const count = frames.length;
  const coverageDeg = count >= 4 ? 360 : Math.min(360, Math.round((count / 4) * 360));
  const metrics = frames.map((f, idx) => {
    const cm = clientMetrics?.[idx];
    if (
      cm &&
      Number.isFinite(cm.avgLuma) &&
      Number.isFinite(cm.darkPatchRatio) &&
      Number.isFinite(cm.stainRatio) &&
      Number.isFinite(cm.edgeContrast)
    ) {
      return cm;
    }
    return analyzeFrameBytesDeterministic(f.data);
  });

  const avgLuma = metrics.reduce((a, m) => a + m.avgLuma, 0) / count;
  const avgDark = metrics.reduce((a, m) => a + m.darkPatchRatio, 0) / count;
  const maxDark = Math.max(...metrics.map((m) => m.darkPatchRatio));
  const avgStain = metrics.reduce((a, m) => a + m.stainRatio, 0) / count;
  const maxEdge = Math.max(...metrics.map((m) => m.edgeContrast));

  const lowLightPenalty = avgLuma < 85 ? 18 : avgLuma < 115 ? 9 : 0;
  const humidityRisk = Math.round(
    Math.min(92, Math.max(16, 18 + avgDark * 125 + avgStain * 95 + lowLightPenalty))
  );
  const moldDetected = maxDark >= 0.22 || humidityRisk >= 66;
  const cracksDetected = maxEdge >= 0.62;
  const wallScore = Math.round(
    Math.max(
      18,
      Math.min(
        96,
        100 - humidityRisk * 0.68 - (moldDetected ? 12 : 0) - (cracksDetected ? 8 : 0)
      )
    )
  );

  const sectorNames = ["Vue 1 (0°)", "Vue 2 (90°)", "Vue 3 (180°)", "Vue 4 (270°)"];
  const observations = metrics.map((m, idx) => {
    const sector = sectorNames[idx] || `Vue ${idx + 1}`;
    const lightTag = m.avgLuma < 85 ? "faible luminosité" : m.avgLuma > 165 ? "surface bien éclairée" : "éclairage modéré";
    if (m.darkPatchRatio >= 0.22) {
      return `${sector} : zone sombre suspecte (${Math.round(m.darkPatchRatio * 100)}% surface, ${lightTag}) — risque condensation/moisissure.`;
    }
    if (m.edgeContrast >= 0.62) {
      return `${sector} : irrégularités ou micro-fissures possibles détectées (${lightTag}).`;
    }
    if (m.stainRatio >= 0.16) {
      return `${sector} : variations de teinte ou salpêtre potentiel à surveiller (${lightTag}).`;
    }
    return `${sector} : enduit homogène sans tache critique détectée (${lightTag}).`;
  });

  const visualSummary =
    count > 1
      ? `Scan 360° (${count} vues) : risque d'humidité murale estimé à ${humidityRisk}%${
          moldDetected ? " avec zones sombres suspectes" : ""
        }${cracksDetected ? " et micro-fissures détectées" : ""}.`
      : `Analyse murale : risque d'humidité murale estimé à ${humidityRisk}% (${
          moldDetected ? "taches sombres à vérifier" : "surface globalement saine"
        }).`;

  return {
    coverageDeg,
    framesAnalyzed: count,
    humidityRisk,
    moldDetected,
    cracksDetected,
    fissuresDetected: cracksDetected,
    wallScore,
    visualSummary,
    observations,
    usedAI: false,
    engine: "oms-fallback" as const,
  };
}

export async function POST(req: Request) {
  let frames: NormalizedFrame[] = [];
  let clientMetrics: FrameMetric[] | undefined;

  try {
    const body = await req.json();
    const defaultMime = typeof body?.mimeType === "string" ? body.mimeType : "image/jpeg";

    if (Array.isArray(body?.frames) && body.frames.length > 0) {
      frames = body.frames
        .slice(0, 4)
        .map((f: string) => normalizeFrame(f, defaultMime))
        .filter((f: NormalizedFrame | null): f is NormalizedFrame => f !== null);
    } else if (typeof body?.image === "string") {
      const single = normalizeFrame(body.image, defaultMime);
      if (single) frames = [single];
    } else if (typeof body?.imageBase64 === "string") {
      const single = normalizeFrame(body.imageBase64, defaultMime);
      if (single) frames = [single];
    }

    if (Array.isArray(body?.frameMetrics)) {
      clientMetrics = body.frameMetrics;
    }

    if (frames.length === 0) {
      return NextResponse.json(
        { error: "Aucune image valide fournie pour l'analyse murale." },
        { status: 400 }
      );
    }

    const fallback = buildDeterministic360Fallback(frames, clientMetrics);
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return NextResponse.json(fallback);
    }

    const isMultiFrame = frames.length > 1;
    const prompt = `Tu es un inspecteur strict en pathologie du bâtiment et humidité murale à Casablanca.
Inspecte attentivement ${
      isMultiFrame
        ? `ces ${frames.length} vues issues d'un balayage 360° d'une pièce`
        : "cette image de mur, plafond ou angle intérieur"
    }.

RECHERCHE ACTIVEMENT SUR TOUTES LES IMAGES :
- Auréoles ou taches d'eau, zones assombries ou humides sur les murs/plafonds
- Peinture qui cloque, s'écaille ou se décolle
- Salpêtre (efflorescences blanchâtres ou poudreuses)
- Moisissures (taches noires, vertes, grises ou jaunâtres dans les angles, plafonds ou bas de murs)
- Décoloration près des fenêtres, plinthes ou plafonds
- Fissures ou micro-fissures d'enduit

BARÈME STRICT POUR "humidityRisk" (entier de 0 à 100) :
- 0 à 14 : RÉSERVÉ UNIQUEMENT aux murs visiblement propres, secs, uniformes et fraîchement peints, sans aucune trace ni usure. Ne renvoie JAMAIS 0 si tu vois une tache, une ombre d'humidité, de la peinture abîmée, du salpêtre ou de l'usure murale.
- 15 à 35 : Légère usure, traces superficielles ou zones faiblement éclairées à surveiller.
- 36 à 60 : Signes modérés d'humidité (auréoles, décoloration, peinture qui travaille, début de salpêtre).
- 61 à 95 : Humidité marquée ou sévère (moisissure visible, peinture cloquée/écaillée, fortes infiltrations).

"wallScore" (entier 0 à 100) doit être inversement cohérent avec les défauts détectés (ex: 100 = mur parfaitement sain, < 45 = défauts importants).

Réponds UNIQUEMENT en JSON valide (100% en français) avec cette structure exacte :
{
  "coverageDeg": ${isMultiFrame ? 360 : 90},
  "framesAnalyzed": ${frames.length},
  "humidityRisk": 42,
  "moldDetected": false,
  "cracksDetected": false,
  "wallScore": 64,
  "visualSummary": "1 à 2 phrases techniques concises en français décrivant exactement ce qui est visible sur les murs.",
  "observations": [
    "Observation concrète en français par vue (max ${frames.length} entrées)"
  ]
}`;

    const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [
      { text: prompt },
      ...frames.map((frame) => ({
        inlineData: {
          mimeType: frame.mimeType,
          data: frame.data,
        },
      })),
    ];

    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${apiKey}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts }],
          generationConfig: {
            responseMimeType: "application/json",
            temperature: 0.15,
          },
        }),
        signal: AbortSignal.timeout(18000),
      }
    );

    if (!res.ok) throw new Error("Gemini Vision failed");
    const data = await res.json();
    const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text;
    const parsed = JSON.parse(rawText);

    const moldDetected = Boolean(parsed.moldDetected ?? parsed.mold_detected ?? parsed.moisissure);
    const cracksDetected = Boolean(
      parsed.cracksDetected ?? parsed.fissuresDetected ?? parsed.cracks_detected ?? parsed.fissures
    );

    const rawHumidity =
      parsed.humidityRisk ??
      parsed.humidity_risk ??
      parsed.risqueHumidite ??
      parsed.risque_humidite ??
      parsed.humidity;
    let humidityRisk = normalizePercentage(rawHumidity);
    if (humidityRisk === null) {
      humidityRisk = fallback.humidityRisk;
    }

    const summaryText =
      typeof parsed.visualSummary === "string" && parsed.visualSummary.trim().length > 0
        ? parsed.visualSummary.trim()
        : fallback.visualSummary;
    const observations = Array.isArray(parsed.observations)
      ? parsed.observations.filter((o: unknown): o is string => typeof o === "string").slice(0, 4)
      : fallback.observations;

    // Prevent collapse to 0% if visual text or mold flag clearly indicates moisture pathology
    const combinedText = `${summaryText} ${observations.join(" ")}`.toLowerCase();
    const mentionsDefect =
      moldDetected ||
      /(moisiss|salp[êe]tr|infiltr|cloqu|[ée]caill|aur[ée]ol|tache|humidit[ée]\s+(visible|marqu|[ée]lev|mod[ée]r))/i.test(
        combinedText
      );
    if (moldDetected && humidityRisk < 55) {
      humidityRisk = Math.max(humidityRisk, 62);
    } else if (mentionsDefect && humidityRisk < 20) {
      humidityRisk = Math.max(28, Math.min(65, fallback.humidityRisk));
    }

    const rawWallScore =
      parsed.wallScore ?? parsed.wall_score ?? parsed.scoreMur ?? parsed.score_mur;
    let wallScore = normalizePercentage(rawWallScore);
    if (wallScore === null) {
      wallScore = Math.round(
        Math.max(15, Math.min(96, 100 - humidityRisk * 0.72 - (moldDetected ? 12 : 0) - (cracksDetected ? 8 : 0)))
      );
    } else if (humidityRisk >= 55 && wallScore > 65) {
      wallScore = Math.max(15, Math.round(100 - humidityRisk * 0.75));
    }

    return NextResponse.json({
      coverageDeg: Number(parsed.coverageDeg) || fallback.coverageDeg,
      framesAnalyzed: frames.length,
      humidityRisk,
      moldDetected,
      cracksDetected,
      fissuresDetected: cracksDetected,
      wallScore,
      visualSummary: summaryText,
      observations: observations.length > 0 ? observations : fallback.observations,
      usedAI: true,
      engine: "gemini",
    });
  } catch {
    if (frames.length > 0) {
      return NextResponse.json(buildDeterministic360Fallback(frames, clientMetrics));
    }
    return NextResponse.json({ error: "Erreur lors de l'analyse murale." }, { status: 500 });
  }
}
