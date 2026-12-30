export function isHuaweiObsConfigured(): boolean {
  return Boolean(process.env.HUAWEI_OBS_BUCKET?.trim());
}

export function buildObsObjectKey(scanId: string, assetType: "wall360" | "certificate_pdf"): string {
  const safeId = scanId.replace(/[^a-zA-Z0-9_-]/g, "");
  const datePrefix = new Date().toISOString().slice(0, 10);
  return `casablanca/${datePrefix}/${safeId}/${assetType}.${assetType === "certificate_pdf" ? "pdf" : "jpg"}`;
}

export function getObsBucketMeta() {
  return {
    configured: isHuaweiObsConfigured(),
    bucket: process.env.HUAWEI_OBS_BUCKET || "homeinspector-media-casablanca",
    endpoint: process.env.HUAWEI_OBS_ENDPOINT || "obs.af-south-1.myhuaweicloud.com",
    encryption: "SSE-KMS (Law 09-08 Compliant)",
  };
}
