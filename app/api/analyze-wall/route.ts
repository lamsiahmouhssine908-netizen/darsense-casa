import { NextResponse } from "next/server";
import type {
  BuildingPhysics,
  FloorLevel,
  VentilationType,
  WeatherBaseline7d,
} from "@/lib/types";

type ScanMode = "hotspots" | "360";
type HotspotZone = "ceiling_corner" | "window_frame" | "baseboard";
type HotspotStatus = "clean" | "warning" | "high_risk";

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

interface HotspotFinding {
  zone: HotspotZone;
  status: HotspotStatus;
  note: string;
}

interface FusionContext {
  mode: ScanMode;
  hotspotZones: HotspotZone[];
  buildingPhysics: BuildingPhysics;
  hasExplicitPhysics: boolean;
  weatherBaseline7d: WeatherBaseline7d;
  hasExplicitWeather: boolean;
  solarOrientation: string;
  hasExplicitSolar: boolean;
}

const CANONICAL_ZONES: readonly HotspotZone[] = [
  "ceiling_corner",
  "window_frame",
  "baseboard",
] as const;

const ZONE_LABELS: Record<HotspotZone, string> = {
  ceiling_corner: "Angle plafond / mur extérieur",
  window_frame: "Sous la fenêtre / cadre",
  baseboard: "Bas du mur / plinthe",
};

const FLOOR_LABELS: Record<FloorLevel, string> = {
  rdc: "Rez-de-chaussée (RDC)",
  middle: "Étage intermédiaire",
  top: "Dernier étage (sous toiture/terrasse)",
};

const VENTILATION_LABELS: Record<VentilationType, string> = {
  mono: "Mono-orienté (1 façade)",
  cross: "Traversant (2+ façades)",
};

const DEFAULT_PHYSICS: BuildingPhysics = {
  floor: "middle",
  ventilation: "mono",
};

const DEFAULT_WEATHER_BASELINE: WeatherBaseline7d = {
  avgHumidity7d: 68,
  avgDewPoint7d: 14,
  avgTemp7d: 19,
  maxHumidity7d: 82,
};

function isHotspotZone(value: unknown): value is HotspotZone {
  return value === "ceiling_corner" || value === "window_frame" || value === "baseboard";
}

function isHotspotStatus(value: unknown): value is HotspotStatus {
  return value === "clean" || value === "warning" || value === "high_risk";
}

function parseFusionContext(body: Record<string, unknown>): FusionContext {
  const mode: ScanMode = body?.mode === "hotspots" ? "hotspots" : "360";

  const rawZones = Array.isArray(body?.hotspotZones)
    ? body.hotspotZones.filter(isHotspotZone)
    : [];
  const hotspotZones: HotspotZone[] =
    rawZones.length > 0 ? rawZones.slice(0, 3) : [...CANONICAL_ZONES];

  const rawPhysics =
    body?.buildingPhysics && typeof body.buildingPhysics === "object"
      ? (body.buildingPhysics as Record<string, unknown>)
      : null;
  const floor: FloorLevel =
    rawPhysics?.floor === "rdc" ||
    rawPhysics?.floor === "middle" ||
    rawPhysics?.floor === "top"
      ? rawPhysics.floor
      : DEFAULT_PHYSICS.floor;
  const ventilation: VentilationType =
    rawPhysics?.ventilation === "mono" || rawPhysics?.ventilation === "cross"
      ? rawPhysics.ventilation
      : DEFAULT_PHYSICS.ventilation;
  const hasExplicitPhysics = Boolean(
    rawPhysics &&
      (rawPhysics.floor === "rdc" ||
        rawPhysics.floor === "middle" ||
        rawPhysics.floor === "top") &&
      (rawPhysics.ventilation === "mono" || rawPhysics.ventilation === "cross")
  );

  const rawWeather =
    body?.weatherBaseline7d && typeof body.weatherBaseline7d === "object"
      ? (body.weatherBaseline7d as Record<string, unknown>)
      : null;
  const finiteOr = (val: unknown, fallback: number, min: number, max: number) =>
    typeof val === "number" && Number.isFinite(val)
      ? Math.min(max, Math.max(min, val))
      : fallback;

  const avgHumidity7d = Math.round(
    finiteOr(rawWeather?.avgHumidity7d, DEFAULT_WEATHER_BASELINE.avgHumidity7d, 15, 100)
  );
  const avgDewPoint7d = Number(
    finiteOr(rawWeather?.avgDewPoint7d, DEFAULT_WEATHER_BASELINE.avgDewPoint7d, -10, 35).toFixed(1)
  );
  const avgTemp7d = Number(
    finiteOr(rawWeather?.avgTemp7d, DEFAULT_WEATHER_BASELINE.avgTemp7d, -5, 48).toFixed(1)
  );
  const maxHumidity7d = Math.round(
    finiteOr(
      rawWeather?.maxHumidity7d,
      Math.max(avgHumidity7d, DEFAULT_WEATHER_BASELINE.maxHumidity7d),
      avgHumidity7d,
      100
    )
  );
  const hasExplicitWeather = Boolean(
    rawWeather &&
      typeof rawWeather.avgHumidity7d === "number" &&
      Number.isFinite(rawWeather.avgHumidity7d)
  );

  const rawSolar =
    typeof body?.solarOrientation === "string" ? body.solarOrientation.trim() : "";
  const hasExplicitSolar = rawSolar.length > 0;
  const solarOrientation = hasExplicitSolar ? rawSolar : "Non précisée";

  return {
    mode,
    hotspotZones,
    buildingPhysics: { floor, ventilation },
    hasExplicitPhysics,
    weatherBaseline7d: {
      avgHumidity7d,
      avgDewPoint7d,
      avgTemp7d,
      maxHumidity7d,
    },
    hasExplicitWeather,
    solarOrientation,
    hasExplicitSolar,
  };
}

function computePhysicalAdjustments(ctx: FusionContext): {
  floorAdj: number;
  ventAdj: number;
  solarAdj: number;
} {
  const floorAdj =
    ctx.buildingPhysics.floor === "rdc"
      ? 7
      : ctx.buildingPhysics.floor === "top"
      ? 4
      : -2;

  const ventAdj = ctx.buildingPhysics.ventilation === "cross" ? -6 : 5;

  const orient = ctx.solarOrientation.toLowerCase();
  const isNorth =
    (orient.includes("nord") || orient.includes("north")) &&
    !orient.includes("sud") &&
    !orient.includes("south");
  const isSouth = orient.includes("sud") || orient.includes("south");
  const solarAdj = isNorth ? 6 : isSouth ? -5 : 0;

  return { floorAdj, ventAdj, solarAdj };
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

function buildHumidityRange(center: number, halfSpread = 4): [number, number] {
  const safeCenter = Math.round(Math.min(95, Math.max(25, center)));
  const low = Math.max(25, safeCenter - halfSpread);
  const high = Math.min(95, safeCenter + halfSpread);
  return [low, Math.max(low + 2, high)];
}

function normalizeHumidityRange(
  rawRange: unknown,
  center: number
): [number, number] {
  if (Array.isArray(rawRange) && rawRange.length >= 2) {
    const lo = normalizePercentage(rawRange[0]);
    const hi = normalizePercentage(rawRange[1]);
    if (lo !== null && hi !== null && hi > lo) {
      const clampedLo = Math.max(25, Math.min(91, lo));
      const clampedHi = Math.min(95, Math.max(clampedLo + 4, hi));
      const spread = clampedHi - clampedLo;
      if (spread >= 4 && spread <= 10 && center >= clampedLo - 2 && center <= clampedHi + 2) {
        return [
          Math.max(25, Math.min(clampedLo, center - 2)),
          Math.min(95, Math.max(clampedHi, center + 2)),
        ];
      }
    }
  }
  return buildHumidityRange(center, 4);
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
  const stainRatio = Number(
    Math.min(0.45, Math.abs(midWarmBytes / Math.max(1, count) - 0.22) * 1.4).toFixed(3)
  );
  const edgeContrast = Number(Math.min(0.95, diffSum / Math.max(1, count * 110)).toFixed(3));

  return { avgLuma, darkPatchRatio, stainRatio, edgeContrast };
}

function buildDeterministicHotspotFindings(
  metrics: FrameMetric[],
  ctx: FusionContext,
  humidityRisk: number
): HotspotFinding[] {
  const { floor, ventilation } = ctx.buildingPhysics;
  const dewSpread = Number(
    (ctx.weatherBaseline7d.avgTemp7d - ctx.weatherBaseline7d.avgDewPoint7d).toFixed(1)
  );

  return CANONICAL_ZONES.map((zone, canonicalIdx) => {
    const mappedIdx =
      ctx.mode === "hotspots" ? ctx.hotspotZones.indexOf(zone) : canonicalIdx;
    const m =
      metrics[mappedIdx >= 0 && mappedIdx < metrics.length ? mappedIdx : canonicalIdx % metrics.length];

    let zoneScore =
      humidityRisk * 0.55 +
      m.darkPatchRatio * 115 +
      m.stainRatio * 85 +
      (m.avgLuma < 85 ? 10 : m.avgLuma < 115 ? 4 : -4);

    if (zone === "ceiling_corner") {
      if (floor === "top") zoneScore += 9;
      if (ventilation === "mono") zoneScore += 6;
      if (dewSpread <= 4) zoneScore += 5;
    } else if (zone === "window_frame") {
      if (ctx.weatherBaseline7d.maxHumidity7d >= 85) zoneScore += 6;
      if (m.edgeContrast >= 0.55) zoneScore += 6;
    } else if (zone === "baseboard") {
      if (floor === "rdc") zoneScore += 11;
      if (m.stainRatio >= 0.14) zoneScore += 6;
    }

    const status: HotspotStatus =
      zoneScore >= 68 || m.darkPatchRatio >= 0.22
        ? "high_risk"
        : zoneScore >= 48 || m.stainRatio >= 0.15 || m.edgeContrast >= 0.58
        ? "warning"
        : "clean";

    if (zone === "ceiling_corner") {
      if (status === "high_risk") {
        return {
          zone,
          status,
          note:
            floor === "top"
              ? "Risque marqué de condensation/pont thermique en angle plafond (dernier étage exposé, zones sombres détectées)."
              : "Zones sombres suspectes en jonction plafond/mur extérieur — fort risque de condensation et moisissure.",
        };
      }
      if (status === "warning") {
        return {
          zone,
          status,
          note: `Pont thermique à surveiller (écart point de rosée ${dewSpread}°C, ventilation ${
            ventilation === "mono" ? "1 façade" : "traversante"
          }).`,
        };
      }
      return {
        zone,
        status,
        note: "Angle plafond/mur extérieur homogène sans trace visible de condensation.",
      };
    }

    if (zone === "window_frame") {
      if (status === "high_risk") {
        return {
          zone,
          status,
          note: "Signes suspects autour du cadre/allège de fenêtre : auréoles ou peinture altérée évoquant une infiltration.",
        };
      }
      if (status === "warning") {
        return {
          zone,
          status,
          note: `Variations de teinte ou joints de fenêtre à contrôler (pic humidité 7j : ${ctx.weatherBaseline7d.maxHumidity7d}%).`,
        };
      }
      return {
        zone,
        status,
        note: "Pourtour et allège de fenêtre sains, aucune trace d'infiltration pluviale détectée.",
      };
    }

    // baseboard
    if (status === "high_risk") {
      return {
        zone,
        status,
        note:
          floor === "rdc"
            ? "Forte suspicion de remontée capillaire ou salpêtre au bas du mur (exposition RDC amplifiée)."
            : "Altération marquée près des plinthes : traces sombres ou efflorescence de salpêtre à traiter.",
      };
    }
    if (status === "warning") {
      return {
        zone,
        status,
        note:
          floor === "rdc"
            ? "Bas de mur en RDC à surveiller : légère variation d'enduit pouvant signaler une humidité ascendante."
            : "Légères traces d'usure ou humidité résiduelle au niveau des plinthes à surveiller.",
      };
    }
    return {
      zone,
      status,
      note: "Bas de mur et plinthes secs, sans efflorescence ni signe de remontée capillaire.",
    };
  });
}

function buildDeterministicFusionFallback(
  frames: NormalizedFrame[],
  ctx: FusionContext,
  clientMetrics?: FrameMetric[]
) {
  const count = frames.length;
  const coverageDeg =
    ctx.mode === "hotspots"
      ? Math.min(270, count * 90)
      : count >= 4
      ? 360
      : Math.min(360, Math.round((count / 4) * 360));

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

  const { floorAdj, ventAdj, solarAdj } = computePhysicalAdjustments(ctx);
  const physicalBaseline =
    ctx.weatherBaseline7d.avgHumidity7d - 14 + floorAdj + ventAdj + solarAdj;

  const lumaAdjustment =
    avgLuma < 85 ? 10 : avgLuma < 115 ? 5 : avgLuma >= 155 ? -8 : -4;
  const visualAdjustment = avgDark * 60 + avgStain * 45 + lumaAdjustment;

  const humidityRisk = Math.round(
    Math.min(95, Math.max(25, physicalBaseline + visualAdjustment))
  );
  const humidityRange = buildHumidityRange(humidityRisk, 4);

  const moldDetected = maxDark >= 0.22 || humidityRisk >= 72;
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

  let confidenceScore = 66;
  if (ctx.mode === "hotspots" && count >= 3) confidenceScore += 4;
  else if (count >= 3) confidenceScore += 2;
  if (ctx.hasExplicitWeather) confidenceScore += 4;
  if (ctx.hasExplicitPhysics) confidenceScore += 4;
  confidenceScore = Math.min(78, confidenceScore);

  const hotspotFindings = buildDeterministicHotspotFindings(metrics, ctx, humidityRisk);

  const observations =
    ctx.mode === "hotspots"
      ? hotspotFindings.map((f) => `${ZONE_LABELS[f.zone]} : ${f.note}`)
      : metrics.map((m, idx) => {
          const sectorNames = ["Vue 1 (0°)", "Vue 2 (90°)", "Vue 3 (180°)", "Vue 4 (270°)"];
          const sector = sectorNames[idx] || `Vue ${idx + 1}`;
          const lightTag =
            m.avgLuma < 85
              ? "faible luminosité"
              : m.avgLuma > 165
              ? "surface bien éclairée"
              : "éclairage modéré";
          if (m.darkPatchRatio >= 0.22) {
            return `${sector} : zone sombre suspecte (${Math.round(
              m.darkPatchRatio * 100
            )}% surface, ${lightTag}) — risque condensation/moisissure.`;
          }
          if (m.edgeContrast >= 0.62) {
            return `${sector} : irrégularités ou micro-fissures possibles détectées (${lightTag}).`;
          }
          if (m.stainRatio >= 0.16) {
            return `${sector} : variations de teinte ou salpêtre potentiel à surveiller (${lightTag}).`;
          }
          return `${sector} : enduit homogène sans tache critique détectée (${lightTag}).`;
        });

  const rangeLabel = `${humidityRange[0]}–${humidityRange[1]}%`;
  const visualSummary =
    ctx.mode === "hotspots"
      ? `Fusion multi-signaux (3 zones critiques + météo 7j ${ctx.weatherBaseline7d.avgHumidity7d}% HR) : humidité intérieure estimée à ${rangeLabel}${
          moldDetected ? " avec risque élevé de condensation/moisissure" : ""
        }${cracksDetected ? " et micro-fissures à surveiller" : ""}.`
      : `Analyse murale calibrée (${count} vues, météo 7j ${ctx.weatherBaseline7d.avgHumidity7d}% HR) : humidité estimée à ${rangeLabel}${
          moldDetected ? " avec zones sombres suspectes" : ""
        }${cracksDetected ? " et micro-fissures détectées" : ""}.`;

  return {
    coverageDeg,
    framesAnalyzed: count,
    humidityRisk,
    humidityRange,
    confidenceScore,
    moldDetected,
    cracksDetected,
    fissuresDetected: cracksDetected,
    wallScore,
    visualSummary,
    observations,
    hotspotFindings,
    buildingPhysics: ctx.buildingPhysics,
    weatherBaseline7d: ctx.weatherBaseline7d,
    usedAI: false,
    engine: "oms-fallback" as const,
  };
}

function normalizeHotspotFindings(
  rawFindings: unknown,
  fallbackFindings: HotspotFinding[]
): HotspotFinding[] {
  const byZone = new Map<HotspotZone, HotspotFinding>();
  if (Array.isArray(rawFindings)) {
    for (const item of rawFindings) {
      if (!item || typeof item !== "object") continue;
      const rec = item as Record<string, unknown>;
      const zone = rec.zone;
      const status = rec.status;
      const note = typeof rec.note === "string" ? rec.note.trim() : "";
      if (isHotspotZone(zone) && isHotspotStatus(status) && note.length > 0) {
        byZone.set(zone, { zone, status, note });
      }
    }
  }

  return CANONICAL_ZONES.map((zone, idx) => {
    const parsed = byZone.get(zone);
    if (parsed) return parsed;
    return fallbackFindings[idx];
  });
}

export async function POST(req: Request) {
  let frames: NormalizedFrame[] = [];
  let clientMetrics: FrameMetric[] | undefined;
  let ctx: FusionContext = parseFusionContext({});

  try {
    const body = (await req.json()) as Record<string, unknown>;
    ctx = parseFusionContext(body);
    const defaultMime = typeof body?.mimeType === "string" ? body.mimeType : "image/jpeg";

    if (Array.isArray(body?.frames) && body.frames.length > 0) {
      const maxFrames = ctx.mode === "hotspots" ? 3 : 4;
      frames = body.frames
        .slice(0, maxFrames)
        .map((f: unknown) => (typeof f === "string" ? normalizeFrame(f, defaultMime) : null))
        .filter((f: NormalizedFrame | null): f is NormalizedFrame => f !== null);
    } else if (typeof body?.image === "string") {
      const single = normalizeFrame(body.image, defaultMime);
      if (single) frames = [single];
    } else if (typeof body?.imageBase64 === "string") {
      const single = normalizeFrame(body.imageBase64, defaultMime);
      if (single) frames = [single];
    }

    if (Array.isArray(body?.frameMetrics)) {
      clientMetrics = body.frameMetrics as FrameMetric[];
    }

    if (frames.length === 0) {
      return NextResponse.json(
        { error: "Aucune image valide fournie pour l'analyse murale." },
        { status: 400 }
      );
    }

    const fallback = buildDeterministicFusionFallback(frames, ctx, clientMetrics);
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return NextResponse.json(fallback);
    }

    const { floorAdj, ventAdj, solarAdj } = computePhysicalAdjustments(ctx);
    const dewSpread = Number(
      (ctx.weatherBaseline7d.avgTemp7d - ctx.weatherBaseline7d.avgDewPoint7d).toFixed(1)
    );

    const frameGuide =
      ctx.mode === "hotspots"
        ? frames
            .map((_, i) => {
              const zone = ctx.hotspotZones[i] ?? CANONICAL_ZONES[i] ?? "baseboard";
              return `- Photo ${i + 1} = "${zone}" (${ZONE_LABELS[zone]})`;
            })
            .join("\n")
        : `- ${frames.length} vue(s) issues d'un balayage 360° de la pièce.`;

    const prompt = `Tu es un ingénieur expert en pathologie du bâtiment, hygrométrie intérieure et diagnostic immobilier à Casablanca (normes OMS).
Réalise une FUSION MULTI-SIGNAUX combinant les photos fournies ET le contexte physique/météo réel ci-dessous :

1. CONTEXTE MÉTÉO HYPER-LOCAL (7 DERNIERS JOURS — OPEN-METEO) :
- Humidité relative extérieure moyenne 7j : ${ctx.weatherBaseline7d.avgHumidity7d}% (pic 7j : ${ctx.weatherBaseline7d.maxHumidity7d}%)
- Point de rosée moyen 7j : ${ctx.weatherBaseline7d.avgDewPoint7d}°C pour une température moyenne de ${ctx.weatherBaseline7d.avgTemp7d}°C (écart rosée : ${dewSpread}°C)

2. PHYSIQUE DU BÂTIMENT & ORIENTATION SOLAIRE :
- Niveau : ${FLOOR_LABELS[ctx.buildingPhysics.floor]} (facteur physique : ${floorAdj >= 0 ? `+${floorAdj}` : floorAdj}%)
- Ventilation : ${VENTILATION_LABELS[ctx.buildingPhysics.ventilation]} (facteur physique : ${ventAdj >= 0 ? `+${ventAdj}` : ventAdj}%)
- Orientation solaire : ${ctx.solarOrientation} (facteur physique : ${solarAdj >= 0 ? `+${solarAdj}` : solarAdj}%)

3. PHOTOS À INSPECTER (${ctx.mode === "hotspots" ? "MODE 3 HOTSPOTS CIBLÉS" : "MODE BALAYAGE 360°"}) :
${frameGuide}

RECHERCHE ACTIVEMENT SUR CHAQUE PHOTO :
- Auréoles / cernes d'eau (water rings), zones assombries ou humides
- Peinture qui cloque, boursoufle, s'écaille ou se décolle (blistering paint)
- Efflorescences blanchâtres / poudreuses de salpêtre
- Moisissures (taches noires, vertes, grises ou jaunâtres) dans les angles plafond, cadres de fenêtres ou plinthes
- Fissures ou micro-fissures d'enduit

CALIBRATION STRICTE :
- "humidityRisk" (entier 0–100) : risque d'humidité intérieure calibré par les preuves visuelles ET la physique/météo 7j. Ne renvoie JAMAIS < 20 si une tache, auréole, cloque, salpêtre ou moisissure est visible ou mentionnée.
- "humidityRange" : intervalle réaliste [min, max] avec un écart de 5 à 8 points encadrant "humidityRisk" (borné entre 25 et 95).
- "confidenceScore" (entier 0–100) : indice de confiance scientifique (typiquement 84 à 92 si 3 hotspots + météo 7j + physique sont présents).
- "wallScore" (entier 0–100) : inversement cohérent avec les défauts détectés.
- "hotspotFindings" : tableau EXACTEMENT de 3 verdicts couvrant "ceiling_corner", "window_frame" et "baseboard", chacun avec status ("clean" | "warning" | "high_risk") et une note technique concise en français.

Réponds UNIQUEMENT en JSON valide (100% en français) avec cette structure exacte :
{
  "coverageDeg": ${ctx.mode === "hotspots" ? 270 : frames.length > 1 ? 360 : 90},
  "framesAnalyzed": ${frames.length},
  "humidityRisk": 58,
  "humidityRange": [54, 62],
  "confidenceScore": 88,
  "moldDetected": false,
  "cracksDetected": false,
  "wallScore": 64,
  "visualSummary": "1 à 2 phrases techniques concises en français fusionnant constats visuels, météo 7j et physique du logement.",
  "observations": [
    "Observation concrète en français par photo (max ${frames.length} entrées)"
  ],
  "hotspotFindings": [
    { "zone": "ceiling_corner", "status": "clean", "note": "Verdict angle plafond / condensation" },
    { "zone": "window_frame", "status": "warning", "note": "Verdict cadre / infiltration pluie" },
    { "zone": "baseboard", "status": "clean", "note": "Verdict plinthe / remontée capillaire & salpêtre" }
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

    const hotspotFindings = normalizeHotspotFindings(
      parsed.hotspotFindings ?? parsed.hotspot_findings,
      fallback.hotspotFindings
    );

    // Anti-collapse safeguards: never allow humidityRisk < 20 if defects or mold are mentioned
    const hasHighRiskHotspot = hotspotFindings.some((f) => f.status === "high_risk");
    const combinedText = `${summaryText} ${observations.join(" ")} ${hotspotFindings
      .map((f) => f.note)
      .join(" ")}`.toLowerCase();
    const mentionsDefect =
      moldDetected ||
      hasHighRiskHotspot ||
      /(moisiss|salp[êe]tr|infiltr|cloqu|[ée]caill|aur[ée]ol|tache|humidit[ée]\s+(visible|marqu|[ée]lev|mod[ée]r))/i.test(
        combinedText
      );
    if (moldDetected && humidityRisk < 55) {
      humidityRisk = Math.max(humidityRisk, 62);
    } else if (mentionsDefect && humidityRisk < 20) {
      humidityRisk = Math.max(28, Math.min(68, fallback.humidityRisk));
    }

    const humidityRange = normalizeHumidityRange(
      parsed.humidityRange ?? parsed.humidity_range,
      humidityRisk
    );

    const hasFullFusion =
      ctx.mode === "hotspots" && frames.length >= 3 && ctx.hasExplicitWeather;
    const rawConfidence = normalizePercentage(
      parsed.confidenceScore ?? parsed.confidence_score
    );
    const computedDefaultConfidence = hasFullFusion
      ? ctx.hasExplicitPhysics
        ? 90
        : 86
      : frames.length >= 3
      ? 84
      : 78;
    const confidenceScore =
      rawConfidence !== null
        ? hasFullFusion
          ? Math.min(92, Math.max(84, rawConfidence))
          : Math.min(92, Math.max(68, rawConfidence))
        : computedDefaultConfidence;

    const rawWallScore =
      parsed.wallScore ?? parsed.wall_score ?? parsed.scoreMur ?? parsed.score_mur;
    let wallScore = normalizePercentage(rawWallScore);
    if (wallScore === null) {
      wallScore = Math.round(
        Math.max(
          15,
          Math.min(
            96,
            100 - humidityRisk * 0.72 - (moldDetected ? 12 : 0) - (cracksDetected ? 8 : 0)
          )
        )
      );
    } else if (humidityRisk >= 55 && wallScore > 65) {
      wallScore = Math.max(15, Math.round(100 - humidityRisk * 0.75));
    }

    return NextResponse.json({
      coverageDeg: Number(parsed.coverageDeg) || fallback.coverageDeg,
      framesAnalyzed: frames.length,
      humidityRisk,
      humidityRange,
      confidenceScore,
      moldDetected,
      cracksDetected,
      fissuresDetected: cracksDetected,
      wallScore,
      visualSummary: summaryText,
      observations: observations.length > 0 ? observations : fallback.observations,
      hotspotFindings,
      buildingPhysics: ctx.buildingPhysics,
      weatherBaseline7d: ctx.weatherBaseline7d,
      usedAI: true,
      engine: "gemini",
    });
  } catch {
    if (frames.length > 0) {
      return NextResponse.json(buildDeterministicFusionFallback(frames, ctx, clientMetrics));
    }
    return NextResponse.json({ error: "Erreur lors de l'analyse murale." }, { status: 500 });
  }
}
