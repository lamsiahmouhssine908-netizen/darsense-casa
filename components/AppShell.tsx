"use client";

import { ThemeProvider } from "@/components/ThemeProvider";
import BottomDock from "@/components/BottomDock";

export default function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <ThemeProvider>
      {children}
      <BottomDock />
    </ThemeProvider>
  );
}
