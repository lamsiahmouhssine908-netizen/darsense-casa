"use client";

import { useEffect, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { Layers, Plus, Minus, ChevronDown, ChevronUp } from "lucide-react";
import { HealthMatchResult, PropertyScan } from "@/lib/types";
import { useTheme } from "@/components/ThemeProvider";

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
const CARTO_LIGHT_PLAN_URL =
  HTTPS_PROTO + "{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png";

function buildRingMarkerNode(color: string, isHighlighted: boolean, isDark: boolean): HTMLElement {
  const wrap = document.createElement("div");
  wrap.className = "relative flex h-7 w-7 items-center justify-center";

  if (isHighlighted) {
    const pulse = document.createElement("span");
    pulse.className = "homepulse-ring-pulse pointer-events-none absolute left-1/2 top-1/2 rounded-full";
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
  ring.style.background = isDark ? "rgba(15, 20, 27, 0.78)" : "rgba(255, 255, 255, 0.9)";
  ring.style.boxShadow = isDark
    ? "0 4px 14px rgba(0,0,0,0.6), 0 0 0 1px rgba(255,255,255,0.16)"
    : "0 4px 14px rgba(43,54,69,0.28), 0 0 0 1px rgba(70,85,104,0.18)";
  wrap.appendChild(ring);

  return wrap;
}

function buildPopupNode(
  scan: PropertyScan,
  score: number,
  color: string,
  statusLabel: string,
  isDark: boolean
): HTMLElement {
  const root = document.createElement("div");
  root.className = "w-[224px] max-w-full font-sans";
  root.style.color = isDark ? "#F8FAFC" : "#2B3645";

  const topRow = document.createElement("div");
  topRow.className = "mb-1 flex items-center justify-between gap-2";

  const statusWrap = document.createElement("span");
  statusWrap.className = "inline-flex items-center gap-1.5 text-[11px] font-medium";
  statusWrap.style.color = isDark ? "rgba(248,250,252,0.72)" : "#5D6A7B";
  const dot = document.createElement("span");
  dot.className = "inline-block h-2 w-2 rounded-full";
  dot.style.background = color;
  statusWrap.appendChild(dot);
  statusWrap.appendChild(document.createTextNode(statusLabel));

  const scoreEl = document.createElement("span");
  scoreEl.className = "text-[15px] font-bold tracking-tight";
  scoreEl.style.color = isDark ? "#FFFFFF" : "#465568";
  scoreEl.textContent = `${score}`;
  const scoreMax = document.createElement("span");
  scoreMax.className = "text-[11px] font-medium";
  scoreMax.style.color = isDark ? "rgba(255,255,255,0.45)" : "#7B8796";
  scoreMax.textContent = "/100";
  scoreEl.appendChild(scoreMax);

  topRow.appendChild(statusWrap);
  topRow.appendChild(scoreEl);
  root.appendChild(topRow);

  const hood = document.createElement("div");
  hood.className = "truncate text-sm font-semibold leading-tight";
  hood.style.color = isDark ? "#FFFFFF" : "#2B3645";
  hood.textContent = scan.neighborhood;
  root.appendChild(hood);

  const title = document.createElement("div");
  title.className = "mt-0.5 truncate text-[11px]";
  title.style.color = isDark ? "rgba(255,255,255,0.58)" : "#5D6A7B";
  title.textContent = scan.title;
  root.appendChild(title);

  const metrics = document.createElement("div");
  metrics.className = "mt-2.5 truncate pt-2 text-[11px]";
  metrics.style.borderTop = isDark ? "1px solid rgba(255,255,255,0.12)" : "1px solid #E4E7EC";
  metrics.style.color = isDark ? "rgba(248,250,252,0.82)" : "#465568";
  metrics.textContent = `Soleil ${scan.solar.sunHoursWinter}h/j · Son ${scan.acoustic.ambientDb} dB · Murs ${scan.wall.humidityRisk}%`;
  root.appendChild(metrics);

  const cta = document.createElement("a");
  cta.href = `/report?id=${encodeURIComponent(scan.id)}`;
  cta.className =
    "mt-3 flex h-9 w-full items-center justify-center rounded-full text-xs font-semibold no-underline";
  cta.style.background = isDark ? "#FFFFFF" : "#465568";
  cta.style.color = isDark ? "#0F141B" : "#FFFFFF";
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
  const { theme } = useTheme();
  const isDark = theme === "dark";

  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const dataLayerRef = useRef<L.LayerGroup | null>(null);
  const satelliteLayerRef = useRef<L.TileLayer | null>(null);
  const labelsLayerRef = useRef<L.TileLayer | null>(null);
  const planDarkLayerRef = useRef<L.TileLayer | null>(null);
  const planLightLayerRef = useRef<L.TileLayer | null>(null);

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

    const planDarkLayer = L.tileLayer(CARTO_DARK_PLAN_URL, {
      subdomains: "abcd",
      attribution: "© OpenStreetMap · © CartoDB",
      maxZoom: 19,
    });

    const planLightLayer = L.tileLayer(CARTO_LIGHT_PLAN_URL, {
      subdomains: "abcd",
      attribution: "© OpenStreetMap · © CartoDB",
      maxZoom: 19,
    });

    satelliteLayer.addTo(map);
    labelsLayer.addTo(map);

    satelliteLayerRef.current = satelliteLayer;
    labelsLayerRef.current = labelsLayer;
    planDarkLayerRef.current = planDarkLayer;
    planLightLayerRef.current = planLightLayer;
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
      planDarkLayerRef.current = null;
      planLightLayerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const sat = satelliteLayerRef.current;
    const labels = labelsLayerRef.current;
    const planDark = planDarkLayerRef.current;
    const planLight = planLightLayerRef.current;
    if (!map || !sat || !labels || !planDark || !planLight) return;

    if (mapMode === "satellite") {
      if (map.hasLayer(planDark)) map.removeLayer(planDark);
      if (map.hasLayer(planLight)) map.removeLayer(planLight);
      if (!map.hasLayer(sat)) sat.addTo(map);
      if (!map.hasLayer(labels)) labels.addTo(map);
    } else {
      if (map.hasLayer(sat)) map.removeLayer(sat);
      if (map.hasLayer(labels)) map.removeLayer(labels);
      if (isDark) {
        if (map.hasLayer(planLight)) map.removeLayer(planLight);
        if (!map.hasLayer(planDark)) planDark.addTo(map);
      } else {
        if (map.hasLayer(planDark)) map.removeLayer(planDark);
        if (!map.hasLayer(planLight)) planLight.addTo(map);
      }
    }
  }, [mapMode, isDark]);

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
      const useDarkRing = mapMode === "satellite" || isDark;

      L.circle([scan.lat, scan.lng], {
        radius: isHighlighted ? 520 : 420,
        color,
        weight: isHighlighted ? 1.75 : 1.25,
        opacity: isHighlighted ? 0.68 : 0.48,
        fillColor: color,
        fillOpacity: isHighlighted ? 0.14 : 0.09,
        dashArray: "4 6",
        interactive: false,
      }).addTo(layer);

      const icon = L.divIcon({
        className: "homepulse-ring-icon",
        iconSize: [28, 28],
        iconAnchor: [14, 14],
        popupAnchor: [0, -14],
        html: buildRingMarkerNode(color, isHighlighted, useDarkRing),
      });

      const marker = L.marker([scan.lat, scan.lng], { icon });

      marker.on("click", () => {
        setActiveId(scan.id);
      });

      marker.bindPopup(buildPopupNode(scan, score, color, statusLabel, isDark), {
        maxWidth: 260,
        autoPan: true,
        autoPanPaddingTopLeft: L.point(16, 76),
        autoPanPaddingBottomRight: L.point(16, 56),
      });

      marker.addTo(layer);
    });
  }, [items, highlightedId, activeId, isDark, mapMode]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !highlightedId) return;
    const match = items.find((i) => i.scan.id === highlightedId);
    if (match) {
      map.flyTo([match.scan.lat, match.scan.lng], 13, { duration: 0.8 });
    }
  }, [highlightedId, items]);

  return (
    <div className="homepulse-map relative w-full overflow-hidden bg-[#E4E7EC] dark:bg-[#171E28]">
      <div ref={containerRef} className={className} />

      <div className="absolute right-3 top-[74px] z-[450] flex flex-col overflow-hidden rounded-full border border-[#CBD5E1] bg-white/85 shadow-[0_8px_24px_rgba(43,54,69,0.14)] backdrop-blur-xl dark:border-white/[0.16] dark:bg-[#0F141B]/78 dark:shadow-none">
        <button
          type="button"
          onClick={() => mapRef.current?.zoomIn()}
          aria-label="Zoom avant"
          className="flex h-9 w-9 items-center justify-center text-[#465568] transition hover:bg-[#465568]/10 active:scale-95 dark:text-white/85 dark:hover:bg-white/[0.10] dark:hover:text-white"
        >
          <Plus className="h-4 w-4" strokeWidth={1.75} />
        </button>
        <div className="h-px w-full bg-[#E4E7EC] dark:bg-white/[0.12]" />
        <button
          type="button"
          onClick={() => mapRef.current?.zoomOut()}
          aria-label="Zoom arrière"
          className="flex h-9 w-9 items-center justify-center text-[#465568] transition hover:bg-[#465568]/10 active:scale-95 dark:text-white/85 dark:hover:bg-white/[0.10] dark:hover:text-white"
        >
          <Minus className="h-4 w-4" strokeWidth={1.75} />
        </button>
      </div>

      <div className="absolute bottom-5 left-3 z-[450] inline-flex items-center rounded-full border border-[#CBD5E1] bg-white/88 p-0.5 shadow-[0_8px_24px_rgba(43,54,69,0.14)] backdrop-blur-xl dark:border-white/[0.16] dark:bg-[#0F141B]/80 dark:shadow-none">
        <button
          type="button"
          onClick={() => setMapMode("satellite")}
          className={`rounded-full px-3 py-1 text-[11px] font-medium transition ${
            mapMode === "satellite"
              ? "bg-[#465568] font-semibold text-white dark:bg-white dark:text-[#0F141B]"
              : "text-[#5D6A7B] hover:text-[#2B3645] dark:text-white/70 dark:hover:text-white"
          }`}
        >
          Satellite
        </button>
        <button
          type="button"
          onClick={() => setMapMode("plan")}
          className={`rounded-full px-3 py-1 text-[11px] font-medium transition ${
            mapMode === "plan"
              ? "bg-[#465568] font-semibold text-white dark:bg-white dark:text-[#0F141B]"
              : "text-[#5D6A7B] hover:text-[#2B3645] dark:text-white/70 dark:hover:text-white"
          }`}
        >
          Plan
        </button>
      </div>

      <div className="absolute bottom-5 right-3 z-[450] flex flex-col items-end gap-2">
        {legendOpen && (
          <div className="w-[186px] rounded-2xl border border-[#CBD5E1] bg-white/95 p-3 text-[11px] text-[#2B3645] shadow-[0_16px_40px_rgba(43,54,69,0.18)] backdrop-blur-xl dark:border-white/[0.15] dark:bg-[#0F141B]/92 dark:text-white/85 dark:shadow-[0_16px_40px_rgba(0,0,0,0.6)]">
            <div className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-[#7B8796] dark:text-white/45">
              Légende
            </div>
            <div className="space-y-2">
              <div className="flex items-center gap-2.5">
                <span className="h-3.5 w-3.5 shrink-0 rounded-full border-[3px] border-[#10B981] bg-white dark:bg-[#0F141B]" />
                <span>Logement sain</span>
              </div>
              <div className="flex items-center gap-2.5">
                <span className="h-3.5 w-3.5 shrink-0 rounded-full border-[3px] border-[#F59E0B] bg-white dark:bg-[#0F141B]" />
                <span>À surveiller</span>
              </div>
              <div className="flex items-center gap-2.5">
                <span className="h-3.5 w-3.5 shrink-0 rounded-full border-[3px] border-[#EF4444] bg-white dark:bg-[#0F141B]" />
                <span>Risque élevé</span>
              </div>
              <div className="flex items-center gap-2.5">
                <span className="h-3.5 w-3.5 shrink-0 rounded-full border border-dashed border-[#465568]/60 bg-[#465568]/10 dark:border-white/55 dark:bg-white/10" />
                <span>Zone analysée</span>
              </div>
            </div>
          </div>
        )}

        <button
          type="button"
          onClick={() => setLegendOpen((v) => !v)}
          aria-expanded={legendOpen}
          className="inline-flex items-center gap-1.5 rounded-full border border-[#CBD5E1] bg-white/88 px-3 py-1.5 text-[11px] font-medium text-[#465568] shadow-[0_8px_24px_rgba(43,54,69,0.14)] backdrop-blur-xl transition hover:bg-white active:scale-95 dark:border-white/[0.16] dark:bg-[#0F141B]/80 dark:text-white dark:shadow-none dark:hover:bg-[#0F141B]/95"
        >
          <Layers className="h-3.5 w-3.5 text-[#465568]/80 dark:text-white/75" strokeWidth={1.75} />
          <span>Légende</span>
          {legendOpen ? (
            <ChevronDown className="h-3.5 w-3.5 text-[#7B8796] dark:text-white/60" strokeWidth={1.75} />
          ) : (
            <ChevronUp className="h-3.5 w-3.5 text-[#7B8796] dark:text-white/60" strokeWidth={1.75} />
          )}
        </button>
      </div>
    </div>
  );
}