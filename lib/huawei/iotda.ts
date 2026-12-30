import crypto from "crypto";
import type { IotCertification } from "@/lib/types";

const DEFAULT_SECRET = "homeinspector-iotda-dev-secret";

export function isHuaweiIotdaConfigured(): boolean {
  return Boolean(process.env.HUAWEI_IOTDA_ENDPOINT?.trim() || process.env.HUAWEI_IOTDA_SECRET?.trim());
}

export function signIotTelemetry(params: {
  scanId: string;
  deviceId: string;
  calibratedHumidityPct: number;
  calibratedDb: number;
  pm25: number;
}): string {
  const secret = process.env.HUAWEI_IOTDA_SECRET || DEFAULT_SECRET;
  const canonical = `${params.scanId}|${params.deviceId}|${params.calibratedHumidityPct.toFixed(1)}|${params.calibratedDb.toFixed(1)}|${params.pm25.toFixed(1)}`;
  return crypto.createHmac("sha256", secret).update(canonical).digest("hex");
}

export function verifyIotBadgeSignature(scanId: string, cert?: IotCertification): boolean {
  if (!cert || !cert.certified || !cert.iotdaSignature) return false;
  const expected = signIotTelemetry({
    scanId,
    deviceId: cert.deviceId,
    calibratedHumidityPct: cert.calibratedHumidityPct,
    calibratedDb: cert.calibratedDb,
    pm25: cert.pm25,
  });
  try {
    return crypto.timingSafeEqual(Buffer.from(cert.iotdaSignature), Buffer.from(expected));
  } catch {
    return false;
  }
}
