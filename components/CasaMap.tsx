"use client";

import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { HealthMatchResult, PropertyScan } from "@/lib/types";

interface RankedScan {
  scan: PropertyScan;
  evalResult: HealthMatchResult;
}

export default function CasaMap({
  items,
  className = "h-[46vh] min-h-[320px] w-full sm:h-[420px]",
}: {
  items: RankedScan[];
  className?: string;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [33.578, -7.615],
      zoom: 12,
      zoomControl: false,
    });

    L.control.zoom({ position: "bottomright" }).addTo(map);

    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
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
      const color = score >= 72 ? "#10B981" : score >= 50 ? "#F59E0B" : "#EF4444";

      const marker = L.circleMarker([scan.lat, scan.lng], {
        radius: 11,
        fillColor: color,
        color: "#0D0F14",
        weight: 2.5,
        fillOpacity: 0.92,
      });

      marker.bindPopup(
        `
        <div style="font-family: inherit; width: 210px; max-width: 100%; box-sizing: border-box;">
          <div style="font-size: 11px; color: rgba(255,255,255,0.6); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${scan.neighborhood}</div>
          <div style="font-weight: 600; font-size: 13px; color: #ffffff; margin: 2px 0 8px; line-height: 1.3; word-break: break-word;">${scan.title}</div>
          <div style="display:flex; justify-content:space-between; align-items:center; gap: 8px;">
            <span style="color:${color}; font-weight:700; font-size:15px;">${score}/100</span>
            <a href="/report?id=${scan.id}" style="color:#ffffff; text-decoration:underline; font-size:12px; font-weight:500; white-space:nowrap;">Rapport →</a>
          </div>
          <div style="margin-top:6px; font-size:11px; color:rgba(255,255,255,0.65);">
            Humidité ${scan.wall.humidityRisk}% • ${scan.acoustic.ambientDb} dB
          </div>
        </div>
      `,
        {
          maxWidth: 240,
          autoPan: true,
          autoPanPaddingTopLeft: L.point(16, 16),
          autoPanPaddingBottomRight: L.point(16, 16),
        }
      );

      marker.addTo(layer);
    });
  }, [items]);

  return (
    <div className="relative w-full overflow-hidden bg-[#13161D]">
      <div ref={containerRef} className={className} />
    </div>
  );
}
