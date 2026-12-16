import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "DarSense — Scanner Santé & Qualité de Vie",
    short_name: "DarSense",
    description:
      "Laboratoire virtuel IA pour diagnostiquer humidité, bruit, soleil, réseau et compatibilité santé des logements à Casablanca.",
    start_url: "/",
    display: "standalone",
    background_color: "#09090b",
    theme_color: "#10b981",
    orientation: "portrait",
    icons: [
      {
        src: "/icon.svg",
        sizes: "any",
        type: "image/svg+xml",
        purpose: "any",
      },
    ],
  };
}
