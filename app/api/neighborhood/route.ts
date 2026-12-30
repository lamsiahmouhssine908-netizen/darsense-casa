import { NextResponse } from "next/server";
import type {
  AmenityItem,
  NeighborhoodCategoryCoverage,
  NeighborhoodInsights,
} from "@/lib/types";

import { redisGetJson, redisSetJson } from "@/lib/huawei/redis";

const USER_AGENT = "HomeInspector-Morocco/2.1 (https://homeinspector.ma)";

const OVERPASS_MIRRORS = [
  "https://overpass.openstreetmap.fr/api/interpreter",
  "https://overpass-api.de/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
  "https://lz4.overpass-api.de/api/interpreter",
] as const;

const CORE_PILLARS: {
  type: AmenityItem["type"];
  label: string;
  weight: number;
}[] = [
  { type: "pharmacy", label: "Pharmacies", weight: 22 },
  { type: "school", label: "Écoles & Éducation", weight: 18 },
  { type: "supermarket", label: "Commerces & Courses", weight: 20 },
  { type: "transit", label: "Transports", weight: 18 },
  { type: "park", label: "Parcs & Espaces verts", weight: 12 },
  { type: "clinic", label: "Santé & Cliniques", weight: 10 },
];

interface OverpassElement {
  type?: string;
  id?: number;
  lat?: number;
  lon?: number;
  center?: { lat?: number; lon?: number };
  tags?: Record<string, string>;
}

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const lat = Number(searchParams.get("lat"));
  const lng = Number(searchParams.get("lng"));

  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return NextResponse.json({ ok: false, error: "Coordonnées invalides" }, { status: 400 });
  }

  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(
      lat
    )}&lon=${encodeURIComponent(lng)}&zoom=16&addressdetails=1&accept-language=fr`;

    const res = await fetch(url, {
      headers: {
        "User-Agent": USER_AGENT,
        Accept: "application/json",
      },
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
    });

    if (!res.ok) {
      return NextResponse.json({ ok: false, label: null });
    }

    const data = await res.json();
    const addr = data?.address || {};
    const quartier: string =
      addr.neighbourhood ||
      addr.suburb ||
      addr.quarter ||
      addr.city_district ||
      addr.residential ||
      addr.borough ||
      addr.village ||
      addr.town ||
      "";
    const city: string =
      addr.city || addr.town || addr.municipality || addr.state_district || addr.state || "";

    let label = "";
    if (quartier && city && quartier.toLowerCase() !== city.toLowerCase()) {
      label = `${quartier}, ${city}`;
    } else {
      label = quartier || city || data?.name || "";
    }

    return NextResponse.json(
      {
        ok: Boolean(label),
        label: label || null,
        quartier: quartier || null,
        city: city || null,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch {
    return NextResponse.json({ ok: false, label: null });
  }
}

function haversineM(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000;
  const toRad = (v: number) => (v * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return Math.round(2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

function normalizeNameKey(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\u0600-\u06ff]+/g, " ")
    .trim();
}

function classifyOsmTags(tags: Record<string, string>): AmenityItem["type"] | null {
  const amenity = tags.amenity || "";
  const shop = tags.shop || "";
  const leisure = tags.leisure || "";
  const highway = tags.highway || "";
  const publicTransport = tags.public_transport || "";
  const railway = tags.railway || "";

  if (amenity === "pharmacy") return "pharmacy";
  if (/^(clinic|hospital|doctors)$/.test(amenity)) return "clinic";
  if (/^(school|university|college|kindergarten)$/.test(amenity)) return "school";
  if (
    highway === "bus_stop" ||
    amenity === "bus_station" ||
    /^(station|platform|stop_position)$/.test(publicTransport) ||
    /^(tram_stop|station|halt)$/.test(railway)
  ) {
    return "transit";
  }
  if (/^(park|garden|playground)$/.test(leisure)) return "park";
  if (/^(supermarket|convenience|mall|greengrocer|bakery)$/.test(shop)) return "supermarket";
  if (/^(cafe|restaurant)$/.test(amenity)) return "cafe";

  return null;
}

function formatAmenityName(rawName: string, type: AmenityItem["type"]): string {
  const cleaned = rawName.trim();
  if (type === "transit" && /^L?\d+([.;,\s/-]+L?\d+)*$/i.test(cleaned)) {
    const lines = cleaned
      .replace(/^L/i, "")
      .split(/[.;,\s/-]+/)
      .map((s) => s.replace(/^L/i, "").trim())
      .filter(Boolean);
    if (lines.length === 1) {
      return `Arrêt Bus (ligne ${lines[0]})`;
    }
    if (lines.length > 1) {
      return `Arrêt Bus (lignes ${lines.join(", ")})`;
    }
  }
  return cleaned;
}

/**
 * Fast bounding-box Overpass nwr query split into balanced category buckets
 * (total cap 80 elements with `out center`) so polygons/ways (schools, hospitals,
 * parks) are never crowded out by dense café or bus-stop nodes.
 */
function buildOverpassQuery(lat: number, lng: number, radiusM: number): string {
  const dLat = radiusM / 111320;
  const cosLat = Math.max(0.2, Math.cos((lat * Math.PI) / 180));
  const dLng = radiusM / (111320 * cosLat);
  const south = (lat - dLat).toFixed(5);
  const west = (lng - dLng).toFixed(5);
  const north = (lat + dLat).toFixed(5);
  const east = (lng + dLng).toFixed(5);

  return `[out:json][timeout:7][bbox:${south},${west},${north},${east}];
(
  nwr["amenity"="pharmacy"];
  nwr["amenity"~"^(clinic|hospital|doctors)$"];
);
out center 24;
(
  nwr["amenity"~"^(school|university|college|kindergarten)$"];
  nwr["shop"~"^(supermarket|convenience|mall|greengrocer|bakery)$"];
);
out center 24;
(
  nwr["leisure"~"^(park|garden|playground)$"];
);
out center 10;
(
  nwr["highway"="bus_stop"];
  nwr["amenity"="bus_station"];
  nwr["public_transport"~"^(station|platform|stop_position)$"];
  nwr["railway"~"^(tram_stop|station|halt)$"];
);
out center 14;
(
  nwr["amenity"~"^(cafe|restaurant)$"];
);
out center 8;`;
}

async function fetchSingleMirror(
  mirror: string,
  query: string,
  controller: AbortController
): Promise<OverpassElement[]> {
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(mirror, {
      method: "POST",
      body: `data=${encodeURIComponent(query)}`,
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        "User-Agent": USER_AGENT,
        Accept: "application/json",
      },
      cache: "no-store",
      signal: controller.signal,
    });

    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const contentType = res.headers.get("content-type") || "";
    if (!contentType.includes("json")) {
      throw new Error(`Unexpected content-type: ${contentType}`);
    }

    const data = (await res.json()) as { elements?: unknown };
    if (!Array.isArray(data?.elements)) {
      throw new Error("Missing elements array");
    }

    return data.elements as OverpassElement[];
  } finally {
    clearTimeout(timer);
  }
}

async function queryOverpassMirrors(
  lat: number,
  lng: number,
  radiusM: number
): Promise<{ ok: boolean; elements: OverpassElement[] }> {
  const query = buildOverpassQuery(lat, lng, radiusM);
  const controllers = OVERPASS_MIRRORS.map(() => new AbortController());

  try {
    const elements = await Promise.any(
      OVERPASS_MIRRORS.map((mirror, idx) =>
        fetchSingleMirror(mirror, query, controllers[idx])
      )
    );
    // Abort slower losing mirrors cleanly
    controllers.forEach((c) => {
      try {
        c.abort();
      } catch {
        // ignore
      }
    });
    return { ok: true, elements };
  } catch {
    return { ok: false, elements: [] };
  }
}

function parseRealAmenities(
  elements: OverpassElement[],
  originLat: number,
  originLng: number,
  maxRadiusM: number
): AmenityItem[] {
  const bestByKey = new Map<string, AmenityItem>();

  for (const el of elements) {
    const tags = el.tags;
    if (!tags) continue;

    const type = classifyOsmTags(tags);
    if (!type) continue;

    const rawName = (
      tags["name:fr"] ||
      tags.name ||
      tags["name:en"] ||
      tags["name:ar"] ||
      tags.brand ||
      ""
    ).trim();
    if (!rawName) continue;

    const name = formatAmenityName(rawName, type);
    if (name.length < 2) continue;

    const elLat = typeof el.lat === "number" ? el.lat : el.center?.lat;
    const elLng = typeof el.lon === "number" ? el.lon : el.center?.lon;
    if (typeof elLat !== "number" || typeof elLng !== "number") continue;
    if (!Number.isFinite(elLat) || !Number.isFinite(elLng)) continue;

    const distanceM = haversineM(originLat, originLng, elLat, elLng);
    if (distanceM > maxRadiusM) continue;

    const normKey = normalizeNameKey(name);
    if (!normKey) continue;
    const dedupeKey = `${type}::${normKey}`;

    const candidate: AmenityItem = {
      name,
      type,
      distanceM,
      lat: elLat,
      lng: elLng,
    };

    const existing = bestByKey.get(dedupeKey);
    if (!existing || candidate.distanceM < existing.distanceM) {
      bestByKey.set(dedupeKey, candidate);
    }
  }

  return Array.from(bestByKey.values()).sort((a, b) => a.distanceM - b.distanceM);
}

function selectBalancedAmenities(allSorted: AmenityItem[], limit = 12): AmenityItem[] {
  if (allSorted.length <= limit) return allSorted;

  const byType = new Map<AmenityItem["type"], AmenityItem[]>();
  for (const item of allSorted) {
    const list = byType.get(item.type) ?? [];
    list.push(item);
    byType.set(item.type, list);
  }

  const selected: AmenityItem[] = [];
  const selectedSet = new Set<AmenityItem>();

  const quotas: { type: AmenityItem["type"]; maxPass1: number }[] = [
    { type: "pharmacy", maxPass1: 2 },
    { type: "school", maxPass1: 2 },
    { type: "supermarket", maxPass1: 2 },
    { type: "transit", maxPass1: 2 },
    { type: "park", maxPass1: 2 },
    { type: "clinic", maxPass1: 2 },
    { type: "cafe", maxPass1: 1 },
  ];

  // Pass 1: guarantee diverse representation across all real categories
  for (const { type, maxPass1 } of quotas) {
    const items = byType.get(type) ?? [];
    for (const item of items.slice(0, maxPass1)) {
      if (selected.length >= limit) break;
      if (!selectedSet.has(item)) {
        selected.push(item);
        selectedSet.add(item);
      }
    }
  }

  // Pass 2: fill remaining slots with closest non-cafe items first
  for (const item of allSorted) {
    if (selected.length >= limit) break;
    if (item.type === "cafe" || selectedSet.has(item)) continue;
    selected.push(item);
    selectedSet.add(item);
  }

  // Pass 3: if still room, fill with remaining cafés
  for (const item of allSorted) {
    if (selected.length >= limit) break;
    if (selectedSet.has(item)) continue;
    selected.push(item);
    selectedSet.add(item);
  }

  return selected.sort((a, b) => a.distanceM - b.distanceM);
}

function formatDistanceFr(meters: number): string {
  if (meters >= 1000) {
    return `${(meters / 1000).toFixed(1).replace(".", ",")} km`;
  }
  return `${meters} m`;
}

function formatRadiusFr(radiusM: number): string {
  return `${(radiusM / 1000).toFixed(1).replace(".", ",")} km`;
}

function walkMinutes(meters: number): number {
  return Math.max(1, Math.round(meters / 80));
}

function computeNeighborhoodInsights(
  allAmenities: AmenityItem[],
  searchRadiusM: number
): NeighborhoodInsights {
  const radiusLabel = formatRadiusFr(searchRadiusM);

  const categories: NeighborhoodCategoryCoverage[] = CORE_PILLARS.map((pillar) => {
    const matches = allAmenities.filter((a) => a.type === pillar.type);
    const nearest = matches[0];
    return {
      type: pillar.type,
      label: pillar.label,
      count: matches.length,
      nearestName: nearest?.name,
      nearestDistanceM: nearest?.distanceM,
    };
  });

  const byType = new Map<AmenityItem["type"], NeighborhoodCategoryCoverage>(
    categories.map((c) => [c.type, c])
  );

  // Coverage score (0-100) weighted by real essential proximity
  let rawScore = 0;
  for (const pillar of CORE_PILLARS) {
    const cov = byType.get(pillar.type);
    if (!cov || cov.count === 0 || cov.nearestDistanceM === undefined) continue;
    const d = cov.nearestDistanceM;
    const distFactor = d <= 400 ? 1.0 : d <= 900 ? 0.85 : d <= 1500 ? 0.72 : 0.55;
    rawScore += pillar.weight * distFactor;
  }
  if (allAmenities.length >= 6) rawScore += 4;
  const coverageScore = Math.max(0, Math.min(100, Math.round(rawScore)));

  const strengths: string[] = [];
  const weaknesses: string[] = [];
  const advice: string[] = [];

  const pharmacy = byType.get("pharmacy")!;
  const school = byType.get("school")!;
  const supermarket = byType.get("supermarket")!;
  const transit = byType.get("transit")!;
  const park = byType.get("park")!;
  const clinic = byType.get("clinic")!;
  const nearestCafe = allAmenities.find((a) => a.type === "cafe");

  // Strengths — strictly grounded in actual real place names & distances
  if (pharmacy.count > 0 && pharmacy.nearestName && pharmacy.nearestDistanceM !== undefined) {
    strengths.push(
      `${pharmacy.nearestName} à ${formatDistanceFr(pharmacy.nearestDistanceM)} (${walkMinutes(
        pharmacy.nearestDistanceM
      )} min à pied) — accès rapide aux soins.`
    );
  }
  if (school.count > 0 && school.nearestName && school.nearestDistanceM !== undefined) {
    strengths.push(
      `${school.nearestName} à ${formatDistanceFr(school.nearestDistanceM)} (${walkMinutes(
        school.nearestDistanceM
      )} min à pied) — pratique pour la vie de famille ou les études.`
    );
  }
  if (
    supermarket.count > 0 &&
    supermarket.nearestName &&
    supermarket.nearestDistanceM !== undefined
  ) {
    strengths.push(
      `${supermarket.nearestName} à ${formatDistanceFr(
        supermarket.nearestDistanceM
      )} (${walkMinutes(supermarket.nearestDistanceM)} min à pied) — courses quotidiennes accessibles.`
    );
  }
  if (transit.count > 0 && transit.nearestName && transit.nearestDistanceM !== undefined) {
    strengths.push(
      `${transit.nearestName} à ${formatDistanceFr(transit.nearestDistanceM)} (${walkMinutes(
        transit.nearestDistanceM
      )} min à pied) — accès recensé aux transports en commun.`
    );
  }
  if (park.count > 0 && park.nearestName && park.nearestDistanceM !== undefined) {
    strengths.push(
      `${park.nearestName} à ${formatDistanceFr(park.nearestDistanceM)} — accès proche à un espace vert.`
    );
  }
  if (clinic.count > 0 && clinic.nearestName && clinic.nearestDistanceM !== undefined) {
    strengths.push(
      `${clinic.nearestName} à ${formatDistanceFr(clinic.nearestDistanceM)} — structure médicale à proximité.`
    );
  }
  if (strengths.length < 2 && nearestCafe) {
    strengths.push(
      `${nearestCafe.name} à ${formatDistanceFr(nearestCafe.distanceM)} — vie de quartier et restauration à proximité.`
    );
  }

  // Weaknesses — honest missing essential categories within searched radius
  if (school.count === 0) {
    weaknesses.push(`Aucune école détectée dans un rayon de ${radiusLabel}.`);
  }
  if (park.count === 0) {
    weaknesses.push(`Aucun parc ou espace vert proche recensé dans un rayon de ${radiusLabel}.`);
  }
  if (transit.count === 0) {
    weaknesses.push(`Peu ou pas de transports en commun répertoriés à pied (${radiusLabel}).`);
  }
  if (pharmacy.count === 0) {
    weaknesses.push(`Aucune pharmacie répertoriée dans un rayon de ${radiusLabel}.`);
  }
  if (supermarket.count === 0) {
    weaknesses.push(
      `Aucun supermarché ou commerce d'alimentation recensé dans un rayon de ${radiusLabel}.`
    );
  }
  if (clinic.count === 0 && weaknesses.length < 4) {
    weaknesses.push(`Aucune clinique ou centre de santé recensé dans un rayon de ${radiusLabel}.`);
  }

  // Actionable French advice tailored to real presence & gaps
  if (allAmenities.length === 0) {
    advice.push(
      `Aucun lieu public nommé n'est recensé sur OpenStreetMap dans un rayon de ${radiusLabel} : vérifiez sur place les commerces, écoles et taxis avant de vous engager.`
    );
  } else {
    if (school.count === 0) {
      advice.push(
        "Si vous avez des enfants ou cherchez un quartier familial, privilégiez un secteur plus proche d'établissements scolaires."
      );
    }
    if (transit.count === 0) {
      advice.push(
        "Absence d'arrêt de transport recensé : vérifiez l'accès aux petits taxis ou prévoyez un véhicule personnel."
      );
    }
    if (pharmacy.count > 0 && supermarket.count > 0) {
      advice.push(
        "Bonne couverture commerces et pharmacie : un vrai atout au quotidien et pour la valeur locative ou la revente."
      );
    } else if (pharmacy.count === 0 && clinic.count === 0) {
      advice.push(
        "Peu de services de santé cartographiés à pied : repérez la pharmacie et la clinique les plus proches avant signature."
      );
    }
    if (park.count === 0 && advice.length < 3) {
      advice.push(
        "Aucun espace vert proche recensé : privilégiez un logement bien ventilé, lumineux ou doté d'un balcon/terrasse."
      );
    }
    if (coverageScore >= 75 && advice.length < 3) {
      advice.push(
        `Excellente desserte de quartier (${coverageScore}/100) : concentrez votre négociation sur l'état intérieur (humidité et isolation phonique).`
      );
    }
  }

  return {
    live: true,
    searchRadiusM,
    coverageScore,
    categories,
    strengths: strengths.slice(0, 4),
    weaknesses: weaknesses.slice(0, 4),
    advice: advice.slice(0, 3),
  };
}

function buildOfflineResponse(): {
  amenities: AmenityItem[];
  live: false;
  neighborhoodInsights: NeighborhoodInsights;
} {
  return {
    amenities: [],
    live: false,
    neighborhoodInsights: {
      live: false,
      searchRadiusM: 1500,
      coverageScore: 0,
      categories: [],
      strengths: [],
      weaknesses: [
        "Impossible de contacter la base cartographique OpenStreetMap pour le moment.",
      ],
      advice: [
        "Vérifiez votre connexion et rechargez les lieux à proximité depuis le rapport.",
      ],
    },
  };
}

export async function POST(req: Request) {
  let lat: number | null = null;
  let lng: number | null = null;

  try {
    const body = (await req.json()) as { lat?: unknown; lng?: unknown };
    const parsedLat = Number(body?.lat);
    const parsedLng = Number(body?.lng);
    if (Number.isFinite(parsedLat) && Number.isFinite(parsedLng)) {
      lat = parsedLat;
      lng = parsedLng;
    }
  } catch {
    return NextResponse.json({ error: "Corps JSON invalide" }, { status: 400 });
  }

  if (lat === null || lng === null) {
    return NextResponse.json({ error: "Coordonnées GPS requises" }, { status: 400 });
  }

  // 0. Huawei Cloud DCS Redis sub-10ms geo-tile cache (6h TTL)
  const tileKey = `hi:poi:${lat.toFixed(3)}:${lng.toFixed(3)}`;
  const cachedPoi = await redisGetJson<Record<string, unknown>>(tileKey);
  if (cachedPoi) {
    return NextResponse.json(
      { ...cachedPoi, cacheSource: "huawei_dcs_redis" },
      { headers: { "Cache-Control": "no-store" } }
    );
  }

  // 1. Query Overpass mirrors at 1500m first
  let searchRadiusM = 1500;
  const primary = await queryOverpassMirrors(lat, lng, searchRadiusM);

  if (!primary.ok) {
    return NextResponse.json(buildOfflineResponse(), {
      headers: { "Cache-Control": "no-store" },
    });
  }

  let allRealAmenities = parseRealAmenities(primary.elements, lat, lng, searchRadiusM);

  // 2. Adaptive radius: if < 3 named places found at 1500m, expand to 2500m
  if (allRealAmenities.length < 3) {
    const expanded = await queryOverpassMirrors(lat, lng, 2500);
    if (expanded.ok) {
      searchRadiusM = 2500;
      allRealAmenities = parseRealAmenities(expanded.elements, lat, lng, searchRadiusM);
    }
  }

  const balancedAmenities = selectBalancedAmenities(allRealAmenities, 12);
  const neighborhoodInsights = computeNeighborhoodInsights(allRealAmenities, searchRadiusM);

  const resultPayload = {
    amenities: balancedAmenities,
    live: true,
    neighborhoodInsights,
  };
  await redisSetJson(tileKey, resultPayload, 21600);

  return NextResponse.json(
    { ...resultPayload, cacheSource: "overpass_live" },
    { headers: { "Cache-Control": "no-store" } }
  );
}
