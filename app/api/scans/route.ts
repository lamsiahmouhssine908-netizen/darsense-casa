import { NextResponse } from "next/server";
import type { PropertyScan } from "@/lib/types";
import { fetchScansRds, upsertScanRds } from "@/lib/huawei/rds";
import { redisDel, redisGetJson, redisSetJson } from "@/lib/huawei/redis";
import { signIotTelemetry } from "@/lib/huawei/iotda";

const RECENT_CACHE_KEY = "hi:scans:recent";

export async function GET() {
  const cached = await redisGetJson<PropertyScan[]>(RECENT_CACHE_KEY);
  if (cached) {
    return NextResponse.json({ source: "huawei_dcs_redis", scans: cached });
  }

  const rdsScans = await fetchScansRds(40);
  if (rdsScans) {
    await redisSetJson(RECENT_CACHE_KEY, rdsScans, 120);
    return NextResponse.json({ source: "huawei_rds", scans: rdsScans });
  }

  return NextResponse.json({ source: "local_only", scans: [] });
}

export async function POST(req: Request) {
  let scan: PropertyScan;
  try {
    scan = (await req.json()) as PropertyScan;
  } catch {
    return NextResponse.json({ error: "Payload JSON invalide" }, { status: 400 });
  }

  if (!scan?.id || !scan?.title || !scan?.neighborhood) {
    return NextResponse.json({ error: "Champs scan requis manquants" }, { status: 400 });
  }

  if (scan.iotCertification?.certified) {
    const signature = signIotTelemetry({
      scanId: scan.id,
      deviceId: scan.iotCertification.deviceId,
      calibratedHumidityPct: scan.iotCertification.calibratedHumidityPct,
      calibratedDb: scan.iotCertification.calibratedDb,
      pm25: scan.iotCertification.pm25,
    });
    scan = {
      ...scan,
      iotCertification: {
        ...scan.iotCertification,
        iotdaSignature: signature,
        syncedAt: new Date().toISOString(),
      },
    };
  }

  const persistedRds = await upsertScanRds(scan);
  const cachedRedis = await redisSetJson(`hi:scan:${scan.id}`, scan, 3600);
  await redisDel(RECENT_CACHE_KEY);
  await redisDel("hi:heatmap:casablanca");

  return NextResponse.json(
    {
      ok: true,
      scan,
      storage: {
        huaweiRds: persistedRds,
        huaweiRedis: cachedRedis,
      },
    },
    { status: 201 }
  );
}
