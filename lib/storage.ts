import { HealthProfileId, PropertyScan, SEEDED_CASA_SCANS } from "./types";
import { supabase } from "./supabase";

const SCANS_KEY = "darsense_scans_v1";
const PROFILE_KEY = "darsense_profile_v1";

interface DbScanRow {
  id: string;
  title: string;
  neighborhood: string;
  lat: number;
  lng: number;
  created_at: string;
  profile: HealthProfileId;
  custom_note: string | null;
  solar: PropertyScan["solar"];
  acoustic: PropertyScan["acoustic"];
  wall: PropertyScan["wall"];
  network: PropertyScan["network"];
  amenities: PropertyScan["amenities"];
  health_match: PropertyScan["healthMatch"];
}

function rowToScan(row: DbScanRow): PropertyScan {
  return {
    id: row.id,
    title: row.title,
    neighborhood: row.neighborhood,
    lat: row.lat,
    lng: row.lng,
    createdAt: row.created_at,
    profile: row.profile,
    customNote: row.custom_note || undefined,
    solar: row.solar,
    acoustic: row.acoustic,
    wall: row.wall,
    network: row.network,
    amenities: row.amenities || [],
    healthMatch: row.health_match,
  };
}

function scanToRow(scan: PropertyScan): DbScanRow {
  return {
    id: scan.id,
    title: scan.title,
    neighborhood: scan.neighborhood,
    lat: scan.lat,
    lng: scan.lng,
    created_at: scan.createdAt,
    profile: scan.profile,
    custom_note: scan.customNote || null,
    solar: scan.solar,
    acoustic: scan.acoustic,
    wall: scan.wall,
    network: scan.network,
    amenities: scan.amenities,
    health_match: scan.healthMatch,
  };
}

export function getSavedProfile(): { profile: HealthProfileId; customNote: string } {
  if (typeof window === "undefined") return { profile: "standard", customNote: "" };
  try {
    const raw = localStorage.getItem(PROFILE_KEY);
    return raw ? JSON.parse(raw) : { profile: "standard", customNote: "" };
  } catch {
    return { profile: "standard", customNote: "" };
  }
}

export function saveProfile(profile: HealthProfileId, customNote: string) {
  if (typeof window === "undefined") return;
  localStorage.setItem(PROFILE_KEY, JSON.stringify({ profile, customNote }));
}

function saveLocal(scan: PropertyScan) {
  if (typeof window === "undefined") return;
  try {
    const raw = localStorage.getItem(SCANS_KEY);
    const existing: PropertyScan[] = raw ? JSON.parse(raw) : [];
    const updated = [scan, ...existing.filter((s) => s.id !== scan.id)];
    localStorage.setItem(SCANS_KEY, JSON.stringify(updated));
  } catch {
    // ignore storage quota
  }
}

function getLocalScans(): PropertyScan[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(SCANS_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export async function saveScanAsync(scan: PropertyScan): Promise<void> {
  saveLocal(scan);
  if (!supabase) return;
  try {
    await supabase.from("property_scans").upsert(scanToRow(scan), { onConflict: "id" });
  } catch {
    // local copy already saved
  }
}

export async function fetchAllScans(): Promise<PropertyScan[]> {
  const local = getLocalScans();
  let remote: PropertyScan[] = [];

  if (supabase) {
    try {
      const { data } = await supabase
        .from("property_scans")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(40);
      if (data) remote = (data as DbScanRow[]).map(rowToScan);
    } catch {
      // fallback to local + seeded
    }
  }

  const map = new Map<string, PropertyScan>();
  [...remote, ...local, ...SEEDED_CASA_SCANS].forEach((s) => {
    if (!map.has(s.id)) map.set(s.id, s);
  });
  return Array.from(map.values());
}

export async function fetchScanById(id: string): Promise<PropertyScan | undefined> {
  const localMatch = getLocalScans().find((s) => s.id === id);
  if (supabase) {
    try {
      const { data } = await supabase
        .from("property_scans")
        .select("*")
        .eq("id", id)
        .maybeSingle();
      if (data) {
        const remoteScan = rowToScan(data as DbScanRow);
        if (localMatch?.neighborhoodInsights && !remoteScan.neighborhoodInsights) {
          remoteScan.neighborhoodInsights = localMatch.neighborhoodInsights;
        }
        return remoteScan;
      }
    } catch {
      // fallback below
    }
  }
  if (localMatch) return localMatch;
  return SEEDED_CASA_SCANS.find((s) => s.id === id);
}

export function subscribeToLiveScans(onNewScan: (scan: PropertyScan) => void): () => void {
  if (!supabase) return () => {};
  const channel = supabase
    .channel("darsense-live-scans")
    .on(
      "postgres_changes",
      { event: "INSERT", schema: "public", table: "property_scans" },
      (payload) => {
        if (payload.new) {
          onNewScan(rowToScan(payload.new as DbScanRow));
        }
      }
    )
    .subscribe();

  return () => {
    supabase?.removeChannel(channel);
  };
}
