"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Bus,
  ChevronLeft,
  ChevronRight,
  Coffee,
  ExternalLink,
  GraduationCap,
  HeartPulse,
  MapPin,
  MapPinOff,
  Pill,
  RefreshCw,
  ShoppingBag,
  Trees,
} from "lucide-react";
import { AmenityItem } from "@/lib/types";

interface NearbyArcCarouselProps {
  amenities: AmenityItem[];
  propertyLat: number;
  propertyLng: number;
  neighborhood: string;
  onRefreshAmenities?: () => Promise<void>;
  refreshingAmenities?: boolean;
}

interface ResolvedAmenity extends AmenityItem {
  resolvedLat: number;
  resolvedLng: number;
  hasExactCoords: boolean;
}

const CATEGORY_META: Record<
  AmenityItem["type"],
  {
    label: string;
    description: string;
    accent: string;
  }
> = {
  pharmacy: {
    label: "Pharmacie",
    description:
      "Accès rapide aux soins, ordonnances et produits de santé du quotidien à quelques pas du logement.",
    accent: "text-emerald-300",
  },
  school: {
    label: "École",
    description:
      "Établissement scolaire ou universitaire accessible à pied pour faciliter les trajets quotidiens.",
    accent: "text-sky-300",
  },
  transit: {
    label: "Transport",
    description:
      "Arrêt de bus, station de taxi, tramway ou gare à proximité selon la ville pour faciliter vos déplacements quotidiens.",
    accent: "text-amber-300",
  },
  park: {
    label: "Parc",
    description:
      "Espace vert idéal pour respirer, marcher au calme et profiter d'un îlot de fraîcheur urbain.",
    accent: "text-emerald-300",
  },
  cafe: {
    label: "Café",
    description:
      "Vie de quartier animée à proximité immédiate pour les pauses, rendez-vous ou sessions de travail.",
    accent: "text-orange-200",
  },
  supermarket: {
    label: "Supermarché",
    description:
      "Courses alimentaires et produits essentiels accessibles rapidement sans avoir besoin de voiture.",
    accent: "text-indigo-200",
  },
  clinic: {
    label: "Clinique",
    description:
      "Centre médical et consultations de proximité pour une tranquillité d'esprit au quotidien.",
    accent: "text-rose-300",
  },
};

function CategoryIcon({ type, className }: { type: AmenityItem["type"]; className?: string }) {
  const props = { className: className || "h-3.5 w-3.5", strokeWidth: 1.75 };
  switch (type) {
    case "pharmacy":
      return <Pill {...props} />;
    case "school":
      return <GraduationCap {...props} />;
    case "transit":
      return <Bus {...props} />;
    case "park":
      return <Trees {...props} />;
    case "supermarket":
      return <ShoppingBag {...props} />;
    case "clinic":
      return <HeartPulse {...props} />;
    case "cafe":
    default:
      return <Coffee {...props} />;
  }
}

function formatDistanceFr(distanceM: number): string {
  if (distanceM >= 1000) {
    return `${(distanceM / 1000).toFixed(1).replace(".", ",")} km`;
  }
  return `${Math.round(distanceM)} m`;
}

function estimateWalkMinutes(distanceM: number): number {
  return Math.max(1, Math.round(distanceM / 80));
}

function latLngToEsriTileUrl(lat: number, lng: number, zoom = 17): string {
  const clampedLat = Math.max(-85, Math.min(85, lat));
  const n = 2 ** zoom;
  const x = Math.floor(((lng + 180) / 360) * n);
  const latRad = (clampedLat * Math.PI) / 180;
  const y = Math.floor(
    ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n
  );
  return `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${zoom}/${y}/${x}`;
}

function synthesizeOffsetCoords(
  baseLat: number,
  baseLng: number,
  distanceM: number,
  index: number
): { lat: number; lng: number } {
  const angle = (index * 137.508 * Math.PI) / 180;
  const dLat = (distanceM * Math.cos(angle)) / 111320;
  const dLng = (distanceM * Math.sin(angle)) / (111320 * Math.cos((baseLat * Math.PI) / 180));
  return {
    lat: baseLat + dLat,
    lng: baseLng + dLng,
  };
}

const CARD_WIDTH = 216;
const CARD_GAP = 14;
const CARD_STRIDE = CARD_WIDTH + CARD_GAP;

export default function NearbyArcCarousel({
  amenities,
  propertyLat,
  propertyLng,
  neighborhood,
  onRefreshAmenities,
  refreshingAmenities = false,
}: NearbyArcCarouselProps) {
  const safeLat = Number.isFinite(propertyLat) ? propertyLat : 33.5898;
  const safeLng = Number.isFinite(propertyLng) ? propertyLng : -7.6245;

  const items = useMemo<ResolvedAmenity[]>(() => {
    if (!amenities || amenities.length === 0) return [];

    return amenities.slice(0, 12).map((item, idx) => {
      const hasExactCoords =
        typeof item.lat === "number" &&
        Number.isFinite(item.lat) &&
        typeof item.lng === "number" &&
        Number.isFinite(item.lng);

      if (hasExactCoords) {
        return {
          ...item,
          resolvedLat: item.lat as number,
          resolvedLng: item.lng as number,
          hasExactCoords: true,
        };
      }

      const synth = synthesizeOffsetCoords(safeLat, safeLng, Math.max(80, item.distanceM), idx);
      return {
        ...item,
        resolvedLat: synth.lat,
        resolvedLng: synth.lng,
        hasExactCoords: false,
      };
    });
  }, [amenities, safeLat, safeLng]);

  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const rafRef = useRef<number | null>(null);

  const [activeIndex, setActiveIndex] = useState(0);
  const [offsets, setOffsets] = useState<number[]>(() => items.map((_, i) => i));
  const [reducedMotion, setReducedMotion] = useState(false);
  const [failedTiles, setFailedTiles] = useState<Record<number, boolean>>({});
  const [localRefreshing, setLocalRefreshing] = useState(false);

  const isRefreshing = refreshingAmenities || localRefreshing;

  const handleRefreshClick = async () => {
    if (!onRefreshAmenities || isRefreshing) return;
    setLocalRefreshing(true);
    try {
      await onRefreshAmenities();
    } finally {
      setLocalRefreshing(false);
    }
  };

  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReducedMotion(mq.matches);
    const handler = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    mq.addEventListener("change", handler);
    return () => mq.removeEventListener("change", handler);
  }, []);

  useEffect(() => {
    setActiveIndex((prev) => (items.length === 0 ? 0 : Math.min(prev, items.length - 1)));
    setFailedTiles({});
  }, [items]);

  const updateArc = useCallback(() => {
    const el = scrollerRef.current;
    if (!el || items.length === 0) return;

    const progress = el.scrollLeft / CARD_STRIDE;
    const nextOffsets = items.map((_, idx) => Math.max(-2.5, Math.min(2.5, idx - progress)));
    setOffsets(nextOffsets);

    const nearest = Math.max(0, Math.min(items.length - 1, Math.round(progress)));
    setActiveIndex(nearest);
  }, [items]);

  useEffect(() => {
    updateArc();
    const onResize = () => updateArc();
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("resize", onResize);
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, [updateArc]);

  const handleScroll = () => {
    if (rafRef.current !== null) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      updateArc();
    });
  };

  const scrollToIndex = (index: number) => {
    const el = scrollerRef.current;
    if (!el || items.length === 0) return;
    const clamped = Math.max(0, Math.min(items.length - 1, index));
    el.scrollTo({
      left: clamped * CARD_STRIDE,
      behavior: reducedMotion ? "auto" : "smooth",
    });
  };

  if (items.length === 0) {
    return (
      <section
        aria-label="Lieux à proximité sur la carte"
        className="relative py-2 print:hidden"
      >
        <div className="rounded-2xl border border-[#CBD5E1] bg-white p-5 text-center shadow-[0_8px_24px_rgba(70,85,104,0.06)] dark:border-white/[0.10] dark:bg-[#171E28]/85 dark:shadow-none">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full border border-[#E4E7EC] bg-[#F9FAFC] text-[#5D6A7B] dark:border-white/[0.10] dark:bg-white/[0.05] dark:text-slate-300">
            <MapPinOff className="h-5 w-5" strokeWidth={1.75} />
          </div>

          <h2 className="mt-3 text-base font-semibold tracking-tight text-[#2B3645] dark:text-white">
            Aucun lieu réel chargé pour ces coordonnées
          </h2>
          <p className="mx-auto mt-1.5 max-w-sm text-xs leading-relaxed text-[#5D6A7B] dark:text-slate-400">
            Aucun commerce, école, pharmacie ou arrêt de transport OpenStreetMap n&apos;a encore
            été trouvé autour de ce point ({safeLat.toFixed(4)}, {safeLng.toFixed(4)}).
            HomeInspector n&apos;invente jamais de lieux fictifs.
          </p>

          {onRefreshAmenities && (
            <button
              type="button"
              onClick={handleRefreshClick}
              disabled={isRefreshing}
              className="mt-4 inline-flex h-11 items-center justify-center gap-2 rounded-full bg-[#465568] px-5 text-xs font-semibold text-white shadow-[0_8px_20px_rgba(70,85,104,0.22)] transition hover:bg-[#374454] active:scale-[0.98] disabled:opacity-60 dark:bg-white dark:text-[#0F141B] dark:shadow-none dark:hover:bg-white/90"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${isRefreshing ? "animate-spin" : ""}`}
                strokeWidth={2}
              />
              <span>
                {isRefreshing ? "Recherche en cours..." : "Actualiser les lieux réels"}
              </span>
            </button>
          )}
        </div>
      </section>
    );
  }

  const activeItem = items[activeIndex] || items[0];
  const activeMeta = CATEGORY_META[activeItem.type] || CATEGORY_META.cafe;
  const activeWalkMin = estimateWalkMinutes(activeItem.distanceM);
  const activeDistLabel = formatDistanceFr(activeItem.distanceM);

  const fallbackQueryLocation = neighborhood?.trim()
    ? neighborhood.toLowerCase().includes("maroc")
      ? neighborhood
      : `${neighborhood}, Maroc`
    : "Maroc";

  const mapsUrl = activeItem.hasExactCoords
    ? `https://www.google.com/maps/search/?api=1&query=${activeItem.resolvedLat},${activeItem.resolvedLng}`
    : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
        `${activeItem.name}, ${fallbackQueryLocation}`
      )}`;

  return (
    <section
      aria-label="Lieux à proximité sur la carte"
      className="relative -mx-5 overflow-x-hidden py-3 print:hidden"
    >
      {/* 1. Centered Minimalist Header */}
      <div className="px-6 text-center">
        <h2 className="text-lg font-semibold tracking-tight text-[#465568] dark:text-white">
          À proximité sur la carte
        </h2>
        <p className="mt-1 text-xs text-[#5D6A7B] dark:text-slate-400">
          {items.length} {items.length > 1 ? "lieux réels recensés" : "lieu réel recensé"} autour de
          ce logement
        </p>
      </div>

      {/* 2. Interactive Arc Carousel */}
      <div className="relative mt-4">
        {/* Desktop Left/Right Controls */}
        {items.length > 1 && (
          <>
            <button
              type="button"
              onClick={() => scrollToIndex(activeIndex - 1)}
              disabled={activeIndex === 0}
              aria-label="Lieu précédent"
              className="absolute left-3 top-[132px] z-20 hidden h-9 w-9 items-center justify-center rounded-full border border-[#CBD5E1] bg-white/90 text-[#465568] shadow-md backdrop-blur-xl transition hover:bg-white disabled:opacity-25 dark:border-white/[0.14] dark:bg-[#0F141B]/78 dark:text-white dark:shadow-none dark:hover:bg-white/[0.16] sm:flex"
            >
              <ChevronLeft className="h-4 w-4" strokeWidth={1.75} />
            </button>
            <button
              type="button"
              onClick={() => scrollToIndex(activeIndex + 1)}
              disabled={activeIndex === items.length - 1}
              aria-label="Lieu suivant"
              className="absolute right-3 top-[132px] z-20 hidden h-9 w-9 items-center justify-center rounded-full border border-[#CBD5E1] bg-white/90 text-[#465568] shadow-md backdrop-blur-xl transition hover:bg-white disabled:opacity-25 dark:border-white/[0.14] dark:bg-[#0F141B]/78 dark:text-white dark:shadow-none dark:hover:bg-white/[0.16] sm:flex"
            >
              <ChevronRight className="h-4 w-4" strokeWidth={1.75} />
            </button>
          </>
        )}

        <div
          ref={scrollerRef}
          onScroll={handleScroll}
          className="flex snap-x snap-mandatory gap-[14px] overflow-x-auto px-[calc(50%-108px)] pb-9 pt-4 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden"
        >
          {items.map((item, idx) => {
            const offset = offsets[idx] ?? idx - activeIndex;
            const absOffset = Math.abs(offset);
            const isCenter = idx === activeIndex;

            const rotateDeg = reducedMotion ? 0 : offset * 8;
            const translateY = reducedMotion ? 0 : absOffset * 18;
            const scale = reducedMotion
              ? isCenter
                ? 1
                : 0.96
              : Math.max(0.82, 1 - absOffset * 0.1);
            const opacity = Math.max(0.45, 1 - absOffset * 0.28);

            const meta = CATEGORY_META[item.type] || CATEGORY_META.cafe;
            const tileUrl = latLngToEsriTileUrl(item.resolvedLat, item.resolvedLng, 17);
            const tileFailed = Boolean(failedTiles[idx]);

            return (
              <div
                key={`${item.name}-${idx}`}
                className="w-[216px] shrink-0 snap-center"
                style={{
                  transform: `translate3d(0, ${translateY.toFixed(1)}px, 0) rotate(${rotateDeg.toFixed(
                    2
                  )}deg) scale(${scale.toFixed(3)})`,
                  opacity: Number(opacity.toFixed(3)),
                  zIndex: Math.round(20 - absOffset * 5),
                  willChange: "transform, opacity",
                  transformOrigin: "center 85%",
                }}
              >
                <button
                  type="button"
                  onClick={() => scrollToIndex(idx)}
                  aria-label={`${item.name}, ${meta.label} à ${formatDistanceFr(item.distanceM)}`}
                  aria-pressed={isCenter}
                  className={`group relative block h-[272px] w-full overflow-hidden rounded-[26px] border text-left transition-colors ${
                    isCenter
                      ? "border-[#465568]/40 shadow-[0_20px_44px_rgba(43,54,69,0.28)] dark:border-white/30 dark:shadow-[0_22px_50px_rgba(0,0,0,0.65)]"
                      : "border-[#CBD5E1] shadow-[0_12px_26px_rgba(43,54,69,0.16)] dark:border-white/[0.12] dark:shadow-[0_14px_30px_rgba(0,0,0,0.45)]"
                  } bg-[#171E28]`}
                >
                  {/* Satellite Mini-Map Tile or Dark Cartographic Fallback */}
                  {!tileFailed ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={tileUrl}
                      alt={`Vue satellite de ${item.name}`}
                      loading="lazy"
                      decoding="async"
                      onError={() => setFailedTiles((prev) => ({ ...prev, [idx]: true }))}
                      className="h-full w-full scale-[1.12] object-cover brightness-[0.84] contrast-[1.08] saturate-[0.88] transition-transform duration-500 group-hover:scale-[1.16]"
                    />
                  ) : (
                    <div
                      className="h-full w-full"
                      style={{
                        backgroundImage:
                          "radial-gradient(circle at 50% 45%, rgba(255,255,255,0.09) 0%, rgba(23,30,40,0.92) 68%), linear-gradient(rgba(255,255,255,0.04) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.04) 1px, transparent 1px)",
                        backgroundSize: "100% 100%, 24px 24px, 24px 24px",
                      }}
                    />
                  )}

                  {/* Subtle Radial Vignette */}
                  <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[#0F141B]/55 via-transparent to-[#0F141B]/95" />

                  {/* Glowing Center Map Pin */}
                  <div className="pointer-events-none absolute left-1/2 top-[47%] -translate-x-1/2 -translate-y-1/2">
                    <span className="block h-7 w-7 rounded-full bg-white/15 blur-[2px]" />
                    <span className="absolute left-1/2 top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[#0F141B] bg-white shadow-[0_0_16px_rgba(255,255,255,0.9)]" />
                  </div>

                  {/* Top Pills: Category + Distance */}
                  <div className="absolute inset-x-3 top-3 flex items-center justify-between gap-1.5">
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.16] bg-[#0F141B]/72 px-2.5 py-1 text-[11px] font-medium text-white backdrop-blur-xl">
                      <CategoryIcon type={item.type} className={`h-3 w-3 ${meta.accent}`} />
                      <span>{meta.label}</span>
                    </span>

                    <span className="rounded-full border border-white/[0.14] bg-[#0F141B]/72 px-2.5 py-1 text-[11px] font-medium tabular-nums text-white/90 backdrop-blur-xl">
                      {formatDistanceFr(item.distanceM)}
                    </span>
                  </div>

                  {/* Bottom Place Name */}
                  <div className="absolute inset-x-3.5 bottom-3.5">
                    <div className="line-clamp-2 text-[15px] font-semibold leading-snug text-white drop-shadow-sm">
                      {item.name}
                    </div>
                  </div>
                </button>
              </div>
            );
          })}
        </div>

        {/* Minimal Pagination Dots */}
        {items.length > 1 && (
          <div className="flex items-center justify-center gap-1.5">
            {items.map((item, idx) => (
              <button
                key={`dot-${item.name}-${idx}`}
                type="button"
                onClick={() => scrollToIndex(idx)}
                aria-label={`Afficher ${item.name}`}
                className={`h-1.5 rounded-full transition-all ${
                  idx === activeIndex
                    ? "w-5 bg-[#465568] dark:bg-white"
                    : "w-1.5 bg-[#CBD5E1] hover:bg-[#9DA4AE] dark:bg-white/25 dark:hover:bg-white/45"
                }`}
              />
            ))}
          </div>
        )}
      </div>

      {/* 3. Synced Active Description & Google Maps CTA */}
      <div
        key={`${activeItem.name}-${activeIndex}`}
        className="mx-5 mt-4 rounded-2xl border border-[#CBD5E1] bg-white p-4 text-center shadow-[0_8px_24px_rgba(70,85,104,0.06)] backdrop-blur-xl transition-opacity duration-300 dark:border-white/[0.10] dark:bg-[#171E28]/85 dark:shadow-none"
      >
        <div className="flex items-center justify-center gap-1.5 text-sm font-semibold text-[#465568] dark:text-white">
          <MapPin className="h-3.5 w-3.5 shrink-0 text-[#5D6A7B] dark:text-slate-400" strokeWidth={1.75} />
          <span className="truncate">{activeItem.name}</span>
        </div>

        <div className="mt-1 text-xs font-medium text-[#5D6A7B] dark:text-slate-400">
          {activeMeta.label} • {activeWalkMin} min à pied ({activeDistLabel})
        </div>

        <p className="mt-2.5 text-xs leading-relaxed text-[#465568]/85 dark:text-slate-300">
          {activeMeta.description}
        </p>

        <a
          href={mapsUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-4 inline-flex h-11 w-full items-center justify-center gap-2 rounded-full bg-[#465568] px-5 text-xs font-semibold text-white transition hover:bg-[#374454] active:scale-[0.99] dark:bg-white dark:text-[#0F141B] dark:hover:bg-white/90"
        >
          <span>Ouvrir dans Google Maps</span>
          <ExternalLink className="h-3.5 w-3.5" strokeWidth={2} />
        </a>
      </div>
    </section>
  );
}
