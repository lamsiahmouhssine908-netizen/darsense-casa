import type { Metadata, Viewport } from "next";
import Link from "next/link";
import { Activity, Compass, Map } from "lucide-react";
import "./globals.css";

export const viewport: Viewport = {
  themeColor: "#09090b",
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
};

export const metadata: Metadata = {
  title: "DarSense — Scanner Qualité de Vie & Santé Immobilière | Casablanca",
  description:
    "Laboratoire virtuel IA pour diagnostiquer humidité, bruit, soleil, réseau et compatibilité santé avant de louer ou acheter à Casablanca.",
  icons: {
    icon: "/icon.svg",
    shortcut: "/icon.svg",
    apple: "/icon.svg",
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "DarSense",
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr" className="dark">
      <body className="min-h-screen bg-zinc-950 text-zinc-100 antialiased selection:bg-emerald-500/30">
        <header className="sticky top-0 z-40 border-b border-zinc-800/80 bg-zinc-950/90 backdrop-blur print:hidden">
          <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-3">
            <Link href="/" className="flex items-center gap-2 font-mono text-sm font-bold tracking-tight">
              <span className="flex h-7 w-7 items-center justify-center rounded border border-emerald-500/40 bg-emerald-500/10 text-emerald-400">
                <Activity className="h-4 w-4" />
              </span>
              <span>
                DAR<span className="text-emerald-400">SENSE</span>
              </span>
              <span className="hidden rounded border border-zinc-800 bg-zinc-900 px-1.5 py-0.5 text-[10px] font-normal text-zinc-400 sm:inline">
                CASA LAB
              </span>
            </Link>

            <nav className="flex items-center gap-1 sm:gap-2">
              <Link
                href="/scan"
                className="flex items-center gap-1.5 rounded-md border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 transition hover:border-emerald-500/50 hover:text-emerald-300"
              >
                <Compass className="h-3.5 w-3.5" />
                <span>Labo Scan</span>
              </Link>
              <Link
                href="/explore"
                className="flex items-center gap-1.5 rounded-md border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 transition hover:border-zinc-600"
              >
                <Map className="h-3.5 w-3.5" />
                <span>Explore Casa</span>
              </Link>
            </nav>
          </div>
        </header>

        <main className="mx-auto max-w-5xl px-4 py-6 sm:py-10">{children}</main>
      </body>
    </html>
  );
}
