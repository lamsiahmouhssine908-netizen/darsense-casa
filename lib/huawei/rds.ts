import mysql, { Pool, RowDataPacket } from "mysql2/promise";
import type { PropertyScan } from "@/lib/types";

declare global {
  // eslint-disable-next-line no-var
  var __hiRdsPool: Pool | null | undefined;
}

export function isHuaweiRdsConfigured(): boolean {
  return Boolean(process.env.HUAWEI_RDS_HOST?.trim() && process.env.HUAWEI_RDS_DATABASE?.trim());
}

export function getHuaweiRdsPool(): Pool | null {
  if (!isHuaweiRdsConfigured()) return null;
  if (globalThis.__hiRdsPool !== undefined) return globalThis.__hiRdsPool;

  try {
    const pool = mysql.createPool({
      host: process.env.HUAWEI_RDS_HOST!.trim(),
      port: Number(process.env.HUAWEI_RDS_PORT || 3306),
      user: process.env.HUAWEI_RDS_USER || "root",
      password: process.env.HUAWEI_RDS_PASSWORD || "",
      database: process.env.HUAWEI_RDS_DATABASE!.trim(),
      ssl: process.env.HUAWEI_RDS_SSL === "true" ? { rejectUnauthorized: false } : undefined,
      waitForConnections: true,
      connectionLimit: 8,
      connectTimeout: 4000,
    });
    globalThis.__hiRdsPool = pool;
    return pool;
  } catch {
    globalThis.__hiRdsPool = null;
    return null;
  }
}

export async function pingHuaweiRds(): Promise<{ connected: boolean; latencyMs: number }> {
  const pool = getHuaweiRdsPool();
  if (!pool) return { connected: false, latencyMs: 0 };
  const t0 = performance.now();
  try {
    await pool.query("SELECT 1");
    return { connected: true, latencyMs: Math.max(1, Math.round(performance.now() - t0)) };
  } catch {
    return { connected: false, latencyMs: Math.round(performance.now() - t0) };
  }
}

interface RdsScanRow extends RowDataPacket {
  id: string;
  title: string;
  neighborhood: string;
  lat_grid: number;
  lng_grid: number;
  created_at: Date | string;
  profile: PropertyScan["profile"];
  custom_note: string | null;
  solar_json: string | PropertyScan["solar"];
  acoustic_json: string | PropertyScan["acoustic"];
  wall_json: string | PropertyScan["wall"];
  network_json: string | PropertyScan["network"];
  amenities_json: string | PropertyScan["amenities"];
  neighborhood_json: string | PropertyScan["neighborhoodInsights"] | null;
  health_match_json: string | PropertyScan["healthMatch"];
  iot_cert_json: string | PropertyScan["iotCertification"] | null;
}

function parseJsonCol<T>(val: string | T | null | undefined, fallback: T): T {
  if (val === null || val === undefined) return fallback;
  if (typeof val === "string") {
    try {
      return JSON.parse(val) as T;
    } catch {
      return fallback;
    }
  }
  return val;
}

function rdsRowToScan(row: RdsScanRow): PropertyScan {
  return {
    id: row.id,
    title: row.title,
    neighborhood: row.neighborhood,
    lat: Number(row.lat_grid),
    lng: Number(row.lng_grid),
    createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
    profile: row.profile,
    customNote: row.custom_note || undefined,
    solar: parseJsonCol(row.solar_json, {} as PropertyScan["solar"]),
    acoustic: parseJsonCol(row.acoustic_json, {} as PropertyScan["acoustic"]),
    wall: parseJsonCol(row.wall_json, {} as PropertyScan["wall"]),
    network: parseJsonCol(row.network_json, {} as PropertyScan["network"]),
    amenities: parseJsonCol(row.amenities_json, []),
    neighborhoodInsights: row.neighborhood_json
      ? parseJsonCol(row.neighborhood_json, undefined)
      : undefined,
    healthMatch: parseJsonCol(row.health_match_json, {} as PropertyScan["healthMatch"]),
    iotCertification: row.iot_cert_json
      ? parseJsonCol(row.iot_cert_json, undefined)
      : undefined,
  };
}

export async function upsertScanRds(scan: PropertyScan): Promise<boolean> {
  const pool = getHuaweiRdsPool();
  if (!pool) return false;
  try {
    const latGrid = Number(Number(scan.lat).toFixed(4));
    const lngGrid = Number(Number(scan.lng).toFixed(4));

    await pool.execute(
      `INSERT INTO property_scans (
        id, title, neighborhood, lat_grid, lng_grid, created_at, profile, custom_note,
        global_score, noise_db, humidity_risk, net_5g_mbps,
        iot_certified, iot_device_id, iotda_signature,
        solar_json, acoustic_json, wall_json, network_json,
        amenities_json, neighborhood_json, health_match_json, iot_cert_json
      ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
      ON DUPLICATE KEY UPDATE
        title = VALUES(title),
        profile = VALUES(profile),
        custom_note = VALUES(custom_note),
        global_score = VALUES(global_score),
        health_match_json = VALUES(health_match_json),
        neighborhood_json = VALUES(neighborhood_json),
        iot_certified = VALUES(iot_certified),
        iot_device_id = VALUES(iot_device_id),
        iotda_signature = VALUES(iotda_signature),
        iot_cert_json = VALUES(iot_cert_json)`,
      [
        scan.id,
        scan.title,
        scan.neighborhood,
        latGrid,
        lngGrid,
        new Date(scan.createdAt || Date.now()),
        scan.profile,
        scan.customNote || null,
        Math.round(scan.healthMatch?.globalScore ?? 0),
        Number(scan.acoustic?.ambientDb ?? 45),
        Math.round(scan.wall?.humidityRisk ?? 30),
        Number(scan.network?.downloadMbps ?? 25),
        Boolean(scan.iotCertification?.certified),
        scan.iotCertification?.deviceId || null,
        scan.iotCertification?.iotdaSignature || null,
        JSON.stringify(scan.solar),
        JSON.stringify(scan.acoustic),
        JSON.stringify(scan.wall),
        JSON.stringify(scan.network),
        JSON.stringify(scan.amenities || []),
        scan.neighborhoodInsights ? JSON.stringify(scan.neighborhoodInsights) : null,
        JSON.stringify(scan.healthMatch),
        scan.iotCertification ? JSON.stringify(scan.iotCertification) : null,
      ]
    );
    return true;
  } catch {
    return false;
  }
}

export async function fetchScansRds(limit = 40): Promise<PropertyScan[] | null> {
  const pool = getHuaweiRdsPool();
  if (!pool) return null;
  try {
    const safeLimit = Math.max(1, Math.min(100, Math.floor(limit)));
    const [rows] = await pool.query<RdsScanRow[]>(
      `SELECT * FROM property_scans ORDER BY created_at DESC LIMIT ${safeLimit}`
    );
    return rows.map(rdsRowToScan);
  } catch {
    return null;
  }
}

export async function fetchScanByIdRds(id: string): Promise<PropertyScan | null> {
  const pool = getHuaweiRdsPool();
  if (!pool) return null;
  try {
    const [rows] = await pool.execute<RdsScanRow[]>(
      "SELECT * FROM property_scans WHERE id = ? LIMIT 1",
      [id]
    );
    return rows.length ? rdsRowToScan(rows[0]) : null;
  } catch {
    return null;
  }
}

export interface HeatmapZoneRow {
  neighborhood: string;
  scansCount: number;
  avgScore: number;
  avgNoiseDb: number;
  avgHumidityRisk: number;
  avg5gMbps: number;
  deadZone5g: boolean;
}

export async function fetchHeatmapRds(): Promise<HeatmapZoneRow[] | null> {
  const pool = getHuaweiRdsPool();
  if (!pool) return null;
  try {
    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT neighborhood,
              COUNT(*) AS scans_count,
              ROUND(AVG(global_score), 1) AS avg_score,
              ROUND(AVG(noise_db), 1) AS avg_noise_db,
              ROUND(AVG(humidity_risk), 1) AS avg_humidity_risk,
              ROUND(AVG(net_5g_mbps), 1) AS avg_5g_mbps
       FROM property_scans
       GROUP BY neighborhood
       ORDER BY avg_score DESC`
    );
    return rows.map((r) => ({
      neighborhood: String(r.neighborhood),
      scansCount: Number(r.scans_count),
      avgScore: Number(r.avg_score),
      avgNoiseDb: Number(r.avg_noise_db),
      avgHumidityRisk: Number(r.avg_humidity_risk),
      avg5gMbps: Number(r.avg_5g_mbps),
      deadZone5g: Number(r.avg_5g_mbps) < 15,
    }));
  } catch {
    return null;
  }
}
