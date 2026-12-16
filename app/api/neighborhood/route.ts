import { NextResponse } from "next/server";
import { AmenityItem } from "@/lib/types";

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

const FALLBACK_AMENITIES: AmenityItem[] = [
  { name: "Pharmacie de Proximité", type: "pharmacy", distanceM: 180 },
  { name: "Espace Vert du Quartier", type: "park", distanceM: 340 },
  { name: "Établissement Scolaire / Université", type: "school", distanceM: 260 },
  { name: "Station Tramway / Busway", type: "transit", distanceM: 290 },
  { name: "Café de Quartier", type: "cafe", distanceM: 110 },
];

export async function POST(req: Request) {
  try {
    const { lat, lng } = await req.json();
    const query = `
      [out:json][timeout:4];
      (
        node["amenity"~"pharmacy|cafe|school|university"](around:700,${lat},${lng});
        node["leisure"="park"](around:900,${lat},${lng});
        node["railway"="tram_stop"](around:900,${lat},${lng});
      );
      out body 25;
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
      const name = tags.name || tags["name:fr"] || tags["name:ar"];
      if (!name || seen.has(name)) continue;
      seen.add(name);

      let type: AmenityItem["type"] = "cafe";
      if (tags.amenity === "pharmacy") type = "pharmacy";
      else if (tags.leisure === "park") type = "park";
      else if (tags.amenity === "school" || tags.amenity === "university") type = "school";
      else if (tags.railway === "tram_stop") type = "transit";

      mapped.push({
        name,
        type,
        distanceM: haversineM(lat, lng, el.lat, el.lon),
      });
    }

    mapped.sort((a, b) => a.distanceM - b.distanceM);

    return NextResponse.json({
      amenities: mapped.length > 0 ? mapped.slice(0, 8) : FALLBACK_AMENITIES,
      live: mapped.length > 0,
    });
  } catch {
    return NextResponse.json({ amenities: FALLBACK_AMENITIES, live: false });
  }
}
