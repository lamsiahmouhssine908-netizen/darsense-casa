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
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#F4F4F4" },
    { media: "(prefers-color-scheme: dark)", color: "#0F141B" },
  ],
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
};

export const metadata: Metadata = {
  title: "HomeInspector — Laboratoire Virtuel & Diagnostic Home Score | Casablanca",
  description:
    "Le laboratoire virtuel de poche pour évaluer ensoleillement, acoustique, humidité 360°, réseau et compatibilité santé avant de signer à Casablanca.",
  applicationName: "HomeInspector",
  openGraph: {
    title: "HomeInspector — Diagnostic Home Score & Qualité de Vie | Casablanca",
    description:
      "Analysez ensoleillement, acoustique, humidité 360°, réseau et profil santé avant de louer ou acheter à Casablanca.",
    siteName: "HomeInspector",
    locale: "fr_MA",
    type: "website",
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "HomeInspector",
  },
};

const THEME_INIT_SCRIPT = `(function(){try{var t=localStorage.getItem('homepulse-theme');var theme=(t==='dark'||t==='light')?t:'light';var d=document.documentElement;d.classList.remove('light','dark');d.classList.add(theme);d.style.colorScheme=theme;}catch(e){document.documentElement.classList.add('light');}})();`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr" className={plusJakartaSans.variable} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="min-h-screen bg-[var(--hp-bg)] font-sans text-[var(--hp-text)] antialiased selection:bg-[#465568]/20 dark:selection:bg-white/20">
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
