"use client";

import { useEffect, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { Layers, Plus, Minus, ChevronDown, ChevronUp } from "lucide-react";
import { HealthMatchResult, PropertyScan } from "@/lib/types";

interface RankedScan {
  scan: PropertyScan;
  evalResult: HealthMatchResult;
}

type MapStyleMode = "satellite" | "plan";

const HTTPS_PROTO = "https:" + "//";
const ESRI_SATELLITE_URL =
  HTTPS_PROTO + "server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}";
const CARTO_LABELS_URL =
  HTTPS_PROTO + "{s}.basemaps.cartocdn.com/dark_only_labels/{z}/{x}/{y}{r}.png";
const CARTO_DARK_PLAN_URL =
  HTTPS_PROTO + "{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png";

function buildRingMarkerNode(color: string, isHighlighted: boolean): HTMLElement {
  const wrap = document.createElement("div");
  wrap.className = "relative flex h-7 w-7 items-center justify-center";

  if (isHighlighted) {
    const pulse = document.createElement("span");
    pulse.className = "darsense-ring-pulse pointer-events-none absolute left-1/2 top-1/2 rounded-full";
    pulse.style.width = "26px";
    pulse.style.height = "26px";
    pulse.style.border = `2px solid ${color}`;
    wrap.appendChild(pulse);
  }

  const ring = document.createElement("div");
  const size = isHighlighted ? "22px" : "19px";
  ring.style.width = size;
  ring.style.height = size;
  ring.style.borderRadius = "9999px";
  ring.style.border = `3.5px solid ${color}`;
  ring.style.background = "rgba(13, 15, 20, 0.72)";
  ring.style.boxShadow = "0 4px 14px rgba(0,0,0,0.6), 0 0 0 1px rgba(255,255,255,0.16)";
  wrap.appendChild(ring);

  return wrap;
}

function buildPopupNode(scan: PropertyScan, score: number, color: string, statusLabel: string): HTMLElement {
  const root = document.createElement("div");
  root.className = "w-[224px] max-w-full font-sans text-white";

  const topRow = document.createElement("div");
  topRow.className = "mb-1 flex items-center justify-between gap-2";

  const statusWrap = document.createElement("span");
  statusWrap.className = "inline-flex items-center gap-1.5 text-[11px] font-medium text-white/70";
  const dot = document.createElement("span");
  dot.className = "inline-block h-2 w-2 rounded-full";
  dot.style.background = color;
  statusWrap.appendChild(dot);
  statusWrap.appendChild(document.createTextNode(statusLabel));

  const scoreEl = document.createElement("span");
  scoreEl.className = "text-[15px] font-bold tracking-tight text-white";
  scoreEl.textContent = `${score}`;
  const scoreMax = document.createElement("span");
  scoreMax.className = "text-[11px] font-medium text-white/45";
  scoreMax.textContent = "/100";
  scoreEl.appendChild(scoreMax);

  topRow.appendChild(statusWrap);
  topRow.appendChild(scoreEl);
  root.appendChild(topRow);

  const hood = document.createElement("div");
  hood.className = "truncate text-sm font-semibold leading-tight text-white";
  hood.textContent = scan.neighborhood;
  root.appendChild(hood);

  const title = document.createElement("div");
  title.className = "mt-0.5 truncate text-[11px] text-white/55";
  title.textContent = scan.title;
  root.appendChild(title);

  const metrics = document.createElement("div");
  metrics.className = "mt-2.5 truncate border-t border-white/10 pt-2 text-[11px] text-white/80";
  metrics.textContent = `Soleil ${scan.solar.sunHoursWinter}h/j · Son ${scan.acoustic.ambientDb} dB · Murs ${scan.wall.humidityRisk}%`;
  root.appendChild(metrics);

  const cta = document.createElement("a");
  cta.href = `/report?id=${encodeURIComponent(scan.id)}`;
  cta.className =
    "mt-3 flex h-9 w-full items-center justify-center rounded-full bg-white text-xs font-semibold text-[#0D0F14] no-underline";
  cta.style.color = "#0D0F14";
  cta.textContent = "Voir le diagnostic";
  root.appendChild(cta);

  return root;
}

export default function CasaMap({
  items,
  highlightedId = null,
  className = "h-[46vh] min-h-[340px] w-full sm:h-[440px]",
}: {
  items: RankedScan[];
  highlightedId?: string | null;
  className?: string;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const dataLayerRef = useRef<L.LayerGroup | null>(null);
  const satelliteLayerRef = useRef<L.TileLayer | null>(null);
  const labelsLayerRef = useRef<L.TileLayer | null>(null);
  const planLayerRef = useRef<L.TileLayer | null>(null);

  const [mapMode, setMapMode] = useState<MapStyleMode>("satellite");
  const [legendOpen, setLegendOpen] = useState(false);
  const [activeId, setActiveId] = useState<string | null>(null);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [33.581, -7.618],
      zoom: 12,
      zoomControl: false,
      attributionControl: true,
    });

    const satPane = map.createPane("satellitePane");
    satPane.style.zIndex = "200";
    satPane.classList.add("leaflet-satellite-pane");

    const labelsPane = map.createPane("labelsPane");
    labelsPane.style.zIndex = "350";
    labelsPane.classList.add("leaflet-labels-pane");

    const satelliteLayer = L.tileLayer(ESRI_SATELLITE_URL, {
      pane: "satellitePane",
      attribution: "Imagerie © Esri",
      maxZoom: 19,
    });

    const labelsLayer = L.tileLayer(CARTO_LABELS_URL, {
      pane: "labelsPane",
      subdomains: "abcd",
      attribution: "© CartoDB",
      maxZoom: 19,
    });

    const planLayer = L.tileLayer(CARTO_DARK_PLAN_URL, {
      subdomains: "abcd",
      attribution: "© OpenStreetMap · © CartoDB",
      maxZoom: 19,
    });

    satelliteLayer.addTo(map);
    labelsLayer.addTo(map);

    satelliteLayerRef.current = satelliteLayer;
    labelsLayerRef.current = labelsLayer;
    planLayerRef.current = planLayer;
    dataLayerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    map.on("popupclose", () => {
      setActiveId(null);
    });

    return () => {
      map.remove();
      mapRef.current = null;
      dataLayerRef.current = null;
      satelliteLayerRef.current = null;
      labelsLayerRef.current = null;
      planLayerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const sat = satelliteLayerRef.current;
    const labels = labelsLayerRef.current;
    const plan = planLayerRef.current;
    if (!map || !sat || !labels || !plan) return;

    if (mapMode === "satellite") {
      if (map.hasLayer(plan)) map.removeLayer(plan);
      if (!map.hasLayer(sat)) sat.addTo(map);
      if (!map.hasLayer(labels)) labels.addTo(map);
    } else {
      if (map.hasLayer(sat)) map.removeLayer(sat);
      if (map.hasLayer(labels)) map.removeLayer(labels);
      if (!map.hasLayer(plan)) plan.addTo(map);
    }
  }, [mapMode]);

  useEffect(() => {
    const layer = dataLayerRef.current;
    const map = mapRef.current;
    if (!layer || !map) return;
    layer.clearLayers();

    items.forEach(({ scan, evalResult }) => {
      const score = evalResult.personalMatchScore;
      const color = score >= 72 ? "#10B981" : score >= 50 ? "#F59E0B" : "#EF4444";
      const statusLabel =
        score >= 72 ? "Logement sain" : score >= 50 ? "À surveiller" : "Risque élevé";
      const isHighlighted = scan.id === highlightedId || scan.id === activeId;

      L.circle([scan.lat, scan.lng], {
        radius: isHighlighted ? 520 : 420,
        color,
        weight: isHighlighted ? 1.75 : 1.25,
        opacity: isHighlighted ? 0.65 : 0.45,
        fillColor: color,
        fillOpacity: isHighlighted ? 0.12 : 0.08,
        dashArray: "4 6",
        interactive: false,
      }).addTo(layer);

      const icon = L.divIcon({
        className: "darsense-ring-icon",
        iconSize: [28, 28],
        iconAnchor: [14, 14],
        popupAnchor: [0, -14],
        html: buildRingMarkerNode(color, isHighlighted),
      });

      const marker = L.marker([scan.lat, scan.lng], { icon });

      marker.on("click", () => {
        setActiveId(scan.id);
      });

      marker.bindPopup(buildPopupNode(scan, score, color, statusLabel), {
        maxWidth: 260,
        autoPan: true,
        autoPanPaddingTopLeft: L.point(16, 76),
        autoPanPaddingBottomRight: L.point(16, 56),
      });

      marker.addTo(layer);
    });
  }, [items, highlightedId, activeId]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !highlightedId) return;
    const match = items.find((i) => i.scan.id === highlightedId);
    if (match) {
      map.flyTo([match.scan.lat, match.scan.lng], 13, { duration: 0.8 });
    }
  }, [highlightedId, items]);

  return (
    <div className="darsense-map relative w-full overflow-hidden bg-[#13161D]">
      <div ref={containerRef} className={className} />

      <div className="absolute right-3 top-[74px] z-[450] flex flex-col overflow-hidden rounded-full border border-white/[0.16] bg-[#0D0F14]/75 backdrop-blur-xl">
        <button
          type="button"
          onClick={() => mapRef.current?.zoomIn()}
          aria-label="Zoom avant"
          className="flex h-9 w-9 items-center justify-center text-white/85 transition hover:bg-white/[0.10] hover:text-white active:scale-95"
        >
          <Plus className="h-4 w-4" strokeWidth={1.75} />
        </button>
        <div className="h-px w-full bg-white/[0.12]" />
        <button
          type="button"
          onClick={() => mapRef.current?.zoomOut()}
          aria-label="Zoom arrière"
          className="flex h-9 w-9 items-center justify-center text-white/85 transition hover:bg-white/[0.10] hover:text-white active:scale-95"
        >
          <Minus className="h-4 w-4" strokeWidth={1.75} />
        </button>
      </div>

      <div className="absolute bottom-5 left-3 z-[450] inline-flex items-center rounded-full border border-white/[0.16] bg-[#0D0F14]/80 p-0.5 backdrop-blur-xl">
        <button
          type="button"
          onClick={() => setMapMode("satellite")}
          className={`rounded-full px-3 py-1 text-[11px] font-medium transition ${
            mapMode === "satellite"
              ? "bg-white font-semibold text-[#0D0F14]"
              : "text-white/70 hover:text-white"
          }`}
        >
          Satellite
        </button>
        <button
          type="button"
          onClick={() => setMapMode("plan")}
          className={`rounded-full px-3 py-1 text-[11px] font-medium transition ${
            mapMode === "plan"
              ? "bg-white font-semibold text-[#0D0F14]"
              : "text-white/70 hover:text-white"
          }`}
        >
          Plan
        </button>
      </div>

      <div className="absolute bottom-5 right-3 z-[450] flex flex-col items-end gap-2">
        {legendOpen && (
          <div className="w-[186px] rounded-2xl border border-white/[0.15] bg-[#0D0F14]/90 p-3 text-[11px] text-white/85 shadow-[0_16px_40px_rgba(0,0,0,0.6)] backdrop-blur-xl">
            <div className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-white/45">
              Légende
            </div>
            <div className="space-y-2">
              <div className="flex items-center gap-2.5">
                <span className="h-3.5 w-3.5 shrink-0 rounded-full border-[3px] border-[#10B981] bg-[#0D0F14]" />
                <span>Logement sain</span>
              </div>
              <div className="flex items-center gap-2.5">
                <span className="h-3.5 w-3.5 shrink-0 rounded-full border-[3px] border-[#F59E0B] bg-[#0D0F14]" />
                <span>À surveiller</span>
              </div>
              <div className="flex items-center gap-2.5">
                <span className="h-3.5 w-3.5 shrink-0 rounded-full border-[3px] border-[#EF4444] bg-[#0D0F14]" />
                <span>Risque élevé</span>
              </div>
              <div className="flex items-center gap-2.5">
                <span className="h-3.5 w-3.5 shrink-0 rounded-full border border-dashed border-white/55 bg-white/10" />
                <span>Zone analysée</span>
              </div>
            </div>
          </div>
        )}

        <button
          type="button"
          onClick={() => setLegendOpen((v) => !v)}
          aria-expanded={legendOpen}
          className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.16] bg-[#0D0F14]/80 px-3 py-1.5 text-[11px] font-medium text-white backdrop-blur-xl transition hover:bg-[#0D0F14]/95 active:scale-95"
        >
          <Layers className="h-3.5 w-3.5 text-white/75" strokeWidth={1.75} />
          <span>Légende</span>
          {legendOpen ? (
            <ChevronDown className="h-3.5 w-3.5 text-white/60" strokeWidth={1.75} />
          ) : (
            <ChevronUp className="h-3.5 w-3.5 text-white/60" strokeWidth={1.75} />
          )}
        </button>
      </div>
    </div>
  );
}