"use client";

import { usePathname } from "next/navigation";
import Link from "next/link";
import { Activity, Compass, Map } from "lucide-react";

export default function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isMinimalShell = pathname === "/" || pathname === "/scan";

  if (isMinimalShell) {
    return <>{children}</>;
  }

  return (
    <>
      <header className="sticky top-0 z-40 border-b border-white/[0.08] bg-[#0D0F14]/90 backdrop-blur-xl print:hidden">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-3">
          <Link href="/" className="flex items-center gap-2 font-mono text-sm font-bold tracking-tight">
            <span className="flex h-7 w-7 items-center justify-center rounded border border-emerald-500/40 bg-emerald-500/10 text-emerald-400">
              <Activity className="h-4 w-4" strokeWidth={1.75} />
            </span>
            <span>
              DAR<span className="text-emerald-400">SENSE</span>
            </span>
            <span className="hidden rounded border border-white/10 bg-white/[0.05] px-1.5 py-0.5 text-[10px] font-normal text-zinc-400 sm:inline">
              CASA LAB
            </span>
          </Link>

          <nav className="flex items-center gap-1 sm:gap-2">
            <Link
              href="/scan"
              className="flex items-center gap-1.5 rounded-full border border-white/[0.12] bg-white/[0.06] px-3 py-1.5 text-xs font-medium text-zinc-200 transition hover:border-white/25 hover:text-white"
            >
              <Compass className="h-3.5 w-3.5" strokeWidth={1.75} />
              <span>Labo Scan</span>
            </Link>
            <Link
              href="/explore"
              className="flex items-center gap-1.5 rounded-full border border-white/[0.12] bg-white/[0.06] px-3 py-1.5 text-xs font-medium text-zinc-200 transition hover:border-white/25 hover:text-white"
            >
              <Map className="h-3.5 w-3.5" strokeWidth={1.75} />
              <span>Explore Casa</span>
            </Link>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 py-6 sm:py-10">{children}</main>
    </>
  );
}
