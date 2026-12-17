import { NextResponse } from "next/server";
import { AmenityItem } from "@/lib/types";

const NOMINATIM_USER_AGENT = "DarSense-Casablanca/1.0 (https://darsense-casa.vercel.app)";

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
        "User-Agent": NOMINATIM_USER_AGENT,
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

function buildFallbackAmenities(lat?: number, lng?: number): AmenityItem[] {
  const baseLat = Number.isFinite(lat) ? (lat as number) : 33.5898;
  const baseLng = Number.isFinite(lng) ? (lng as number) : -7.6245;

  return [
    {
      name: "Pharmacie de Proximité",
      type: "pharmacy",
      distanceM: 180,
      lat: baseLat + 0.0012,
      lng: baseLng + 0.0011,
    },
    {
      name: "Station Tramway / Busway",
      type: "transit",
      distanceM: 290,
      lat: baseLat - 0.0019,
      lng: baseLng + 0.0017,
    },
    {
      name: "Café de Quartier",
      type: "cafe",
      distanceM: 110,
      lat: baseLat + 0.0007,
      lng: baseLng - 0.0008,
    },
    {
      name: "Supermarché de Quartier",
      type: "supermarket",
      distanceM: 240,
      lat: baseLat - 0.0014,
      lng: baseLng - 0.0016,
    },
    {
      name: "Établissement Scolaire",
      type: "school",
      distanceM: 260,
      lat: baseLat + 0.0021,
      lng: baseLng - 0.0011,
    },
    {
      name: "Espace Vert du Quartier",
      type: "park",
      distanceM: 340,
      lat: baseLat - 0.0024,
      lng: baseLng + 0.0021,
    },
  ];
}

export async function POST(req: Request) {
  let lat = 33.5898;
  let lng = -7.6245;

  try {
    const body = await req.json();
    if (Number.isFinite(Number(body?.lat))) lat = Number(body.lat);
    if (Number.isFinite(Number(body?.lng))) lng = Number(body.lng);

    const query = `
      [out:json][timeout:4];
      (
        node["amenity"~"pharmacy|cafe|school|university|clinic|hospital"](around:800,${lat},${lng});
        node["shop"="supermarket"](around:800,${lat},${lng});
        node["leisure"="park"](around:900,${lat},${lng});
        node["railway"="tram_stop"](around:900,${lat},${lng});
      );
      out body 30;
    `;

    const res = await fetch("https://overpass-api.de/api/interpreter", {
      method: "POST",
      body: `data=${encodeURIComponent(query)}`,
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      signal: AbortSignal.timeout(4500),
    });

    if (!res.ok) throw new Error("Overpass timeout");
    const data = await res.json();

    const mapped: AmenityItem[] = [];
    const seen = new Set<string>();

    for (const el of data.elements || []) {
      const tags = el.tags || {};
      const name = tags["name:fr"] || tags.name || tags["name:ar"];
      if (!name || seen.has(name)) continue;
      seen.add(name);

      let type: AmenityItem["type"] = "cafe";
      if (tags.amenity === "pharmacy") type = "pharmacy";
      else if (tags.amenity === "clinic" || tags.amenity === "hospital") type = "clinic";
      else if (tags.shop === "supermarket") type = "supermarket";
      else if (tags.leisure === "park") type = "park";
      else if (tags.amenity === "school" || tags.amenity === "university") type = "school";
      else if (tags.railway === "tram_stop") type = "transit";

      mapped.push({
        name,
        type,
        distanceM: haversineM(lat, lng, el.lat, el.lon),
        lat: typeof el.lat === "number" ? el.lat : undefined,
        lng: typeof el.lon === "number" ? el.lon : undefined,
      });
    }

    mapped.sort((a, b) => a.distanceM - b.distanceM);

    return NextResponse.json({
      amenities: mapped.length > 0 ? mapped.slice(0, 8) : buildFallbackAmenities(lat, lng),
      live: mapped.length > 0,
    });
  } catch {
    return NextResponse.json({ amenities: buildFallbackAmenities(lat, lng), live: false });
  }
}
