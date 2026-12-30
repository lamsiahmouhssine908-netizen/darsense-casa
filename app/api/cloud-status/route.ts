import { NextResponse } from "next/server";
import { isHuaweiRdsConfigured, pingHuaweiRds } from "@/lib/huawei/rds";
import { isHuaweiRedisConfigured, pingHuaweiRedis } from "@/lib/huawei/redis";
import { isModelArtsLlmConfigured, isModelArtsWallConfigured } from "@/lib/huawei/modelarts";
import { isHuaweiIotdaConfigured } from "@/lib/huawei/iotda";
import { getObsBucketMeta } from "@/lib/huawei/obs";

export async function GET() {
  const [rdsPing, redisPing] = await Promise.all([pingHuaweiRds(), pingHuaweiRedis()]);
  const obsMeta = getObsBucketMeta();

  return NextResponse.json({
    platform: "HomeInspector — Huawei ICT Competition 2026–2027 (Topic 1)",
    compliance: "Moroccan Law 09-08 & WHO Housing Guidelines",
    services: {
      huaweiRds: {
        status: rdsPing.connected ? "live" : isHuaweiRdsConfigured() ? "configured" : "edge-fallback",
        latencyMs: rdsPing.latencyMs,
      },
      huaweiDcsRedis: {
        status: redisPing.connected ? "live" : isHuaweiRedisConfigured() ? "configured" : "edge-fallback",
        latencyMs: redisPing.latencyMs,
      },
      huaweiModelArtsVision: {
        status: isModelArtsWallConfigured() ? "configured" : "mindspore-edge-fallback",
      },
      huaweiModelArtsLlm: {
        status: isModelArtsLlmConfigured() ? "configured" : "oms-deterministic-fallback",
      },
      huaweiIotda: {
        status: isHuaweiIotdaConfigured() ? "active" : "dev-hmac-signing",
      },
      huaweiObs: {
        status: obsMeta.configured ? "configured" : "local-fallback",
        bucket: obsMeta.bucket,
      },
    },
    timestamp: new Date().toISOString(),
  });
}
