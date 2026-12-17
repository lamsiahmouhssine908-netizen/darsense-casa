import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "HomeInspector — Laboratoire Virtuel & Diagnostic Home Score",
    short_name: "HomeInspector",
    description:
      "Le laboratoire virtuel de poche pour diagnostiquer ensoleillement, acoustique, humidité 360°, réseau et compatibilité santé des logements à Casablanca.",
    start_url: "/",
    display: "standalone",
    background_color: "#F4F4F4",
    theme_color: "#465568",
    orientation: "portrait",
    icons: [
      {
        src: "/brand/homeinspector-app-icon.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
    ],
  };
}
