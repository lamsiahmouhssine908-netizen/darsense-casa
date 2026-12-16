import type { Metadata, Viewport } from "next";
import { Plus_Jakarta_Sans } from "next/font/google";
import AppShell from "@/components/AppShell";
import "./globals.css";

const plusJakartaSans = Plus_Jakarta_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-jakarta",
  display: "swap",
});

export const viewport: Viewport = {
  themeColor: "#0D0F14",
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
    <html lang="fr" className={`dark ${plusJakartaSans.variable}`}>
      <body className="min-h-screen bg-[#0D0F14] font-sans text-white antialiased selection:bg-white/20">
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
