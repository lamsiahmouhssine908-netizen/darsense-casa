import { NextResponse } from "next/server";
import type { PropertyScan } from "@/lib/types";
import { fetchScanByIdRds, isHuaweiRdsConfigured } from "@/lib/huawei/rds";
import { isHuaweiRedisConfigured, redisGetJson, redisSetJson } from "@/lib/huawei/redis";
import { verifyIotBadgeSignature } from "@/lib/huawei/iotda";

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  if (!id) return NextResponse.json({ error: "ID requis" }, { status: 400 });

  if (!isHuaweiRedisConfigured() && !isHuaweiRdsConfigured()) {
    return NextResponse.json({ source: "local_only", scan: null });
  }

  const cacheKey = `hi:scan:${id}`;
  const cached = await redisGetJson<PropertyScan>(cacheKey);
  if (cached) {
    return NextResponse.json({
      source: "huawei_dcs_redis",
      scan: cached,
      iotSignatureValid: verifyIotBadgeSignature(id, cached.iotCertification),
    });
  }

  const rdsScan = await fetchScanByIdRds(id);
  if (rdsScan) {
    await redisSetJson(cacheKey, rdsScan, 3600);
    return NextResponse.json({
      source: "huawei_rds",
      scan: rdsScan,
      iotSignatureValid: verifyIotBadgeSignature(id, rdsScan.iotCertification),
    });
  }

  return NextResponse.json({ source: "not_found", scan: null }, { status: 404 });
}
