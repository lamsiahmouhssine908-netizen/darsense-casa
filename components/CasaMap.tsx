"use client";

import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { HealthMatchResult, PropertyScan } from "@/lib/types";

interface RankedScan {
  scan: PropertyScan;
  evalResult: HealthMatchResult;
}

export default function CasaMap({ items }: { items: RankedScan[] }) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [33.578, -7.615],
      zoom: 12,
      zoomControl: true,
    });

    L.tileLayer("https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png", {
      attribution: "&copy; OpenStreetMap &copy; CARTO",
      maxZoom: 19,
    }).addTo(map);

    mapRef.current = map;
    layerRef.current = L.layerGroup().addTo(map);

    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    const layer = layerRef.current;
    if (!layer) return;
    layer.clearLayers();

    items.forEach(({ scan, evalResult }) => {
      const score = evalResult.personalMatchScore;
      const color = score >= 72 ? "#10b981" : score >= 50 ? "#f59e0b" : "#ef4444";

      const marker = L.circleMarker([scan.lat, scan.lng], {
        radius: 12,
        fillColor: color,
        color: "#09090b",
        weight: 2,
        fillOpacity: 0.9,
      });

      marker.bindPopup(`
        <div style="font-family: monospace; min-width: 180px;">
          <div style="font-size: 10px; color: #a1a1aa;">${scan.neighborhood}</div>
          <div style="font-weight: 700; font-size: 12px; margin: 2px 0 6px;">${scan.title}</div>
          <div style="display:flex; justify-content:space-between; align-items:center;">
            <span style="color:${color}; font-weight:700; font-size:14px;">${score}% MATCH</span>
            <a href="/report?id=${scan.id}" style="color:#10b981; text-decoration:underline; font-size:11px;">Certificat →</a>
          </div>
          <div style="margin-top:6px; font-size:10px; color:#d4d4d8;">
            Humidité: ${scan.wall.humidityRisk}% • Bruit: ${scan.acoustic.ambientDb} dB
          </div>
        </div>
      `);

      marker.addTo(layer);
    });
  }, [items]);

  return (
    <div className="overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900">
      <div ref={containerRef} className="h-72 w-full sm:h-80" />
    </div>
  );
}
