import { NextResponse } from "next/server";
import { fetchHeatmapRds, type HeatmapZoneRow } from "@/lib/huawei/rds";
import { redisGetJson, redisSetJson } from "@/lib/huawei/redis";
import { SEEDED_CASA_SCANS } from "@/lib/types";

const HEATMAP_CACHE_KEY = "hi:heatmap:casablanca";

function buildSeededHeatmap(): HeatmapZoneRow[] {
  const grouped = new Map<string, typeof SEEDED_CASA_SCANS>();
  for (const s of SEEDED_CASA_SCANS) {
    const arr = grouped.get(s.neighborhood) || [];
    arr.push(s);
    grouped.set(s.neighborhood, arr);
  }
  return Array.from(grouped.entries()).map(([neighborhood, list]) => {
    const n = list.length;
    const avgScore = Number((list.reduce((a, b) => a + b.healthMatch.globalScore, 0) / n).toFixed(1));
    const avgNoiseDb = Number((list.reduce((a, b) => a + b.acoustic.ambientDb, 0) / n).toFixed(1));
    const avgHumidityRisk = Number((list.reduce((a, b) => a + b.wall.humidityRisk, 0) / n).toFixed(1));
    const avg5gMbps = Number((list.reduce((a, b) => a + b.network.downloadMbps, 0) / n).toFixed(1));
    return {
      neighborhood,
      scansCount: n,
      avgScore,
      avgNoiseDb,
      avgHumidityRisk,
      avg5gMbps,
      deadZone5g: avg5gMbps < 15,
    };
  });
}

export async function GET() {
  const t0 = performance.now();
  const cached = await redisGetJson<HeatmapZoneRow[]>(HEATMAP_CACHE_KEY);
  if (cached) {
    return NextResponse.json({
      source: "huawei_dcs_redis",
      latencyMs: Math.max(1, Math.round(performance.now() - t0)),
      city: "Casablanca",
      law0908Anonymized: true,
      zones: cached,
    });
  }

  const rdsZones = await fetchHeatmapRds();
  if (rdsZones && rdsZones.length > 0) {
    await redisSetJson(HEATMAP_CACHE_KEY, rdsZones, 1800);
    return NextResponse.json({
      source: "huawei_rds",
      latencyMs: Math.max(1, Math.round(performance.now() - t0)),
      city: "Casablanca",
      law0908Anonymized: true,
      zones: rdsZones,
    });
  }

  return NextResponse.json({
    source: "seeded_fallback",
    latencyMs: Math.max(1, Math.round(performance.now() - t0)),
    city: "Casablanca",
    law0908Anonymized: true,
    zones: buildSeededHeatmap(),
  });
}
