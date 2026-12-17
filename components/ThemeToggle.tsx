"use client";

import { Moon, Sun } from "lucide-react";
import { useTheme } from "@/components/ThemeProvider";

interface ThemeToggleProps {
  size?: "sm" | "md";
  tone?: "surface" | "overlay";
  className?: string;
}

export default function ThemeToggle({
  size = "md",
  tone = "surface",
  className = "",
}: ThemeToggleProps) {
  const { theme, toggleTheme } = useTheme();
  const isDark = theme === "dark";
  const label = isDark ? "Passer en mode clair" : "Passer en mode sombre";

  const sizeClass = size === "sm" ? "h-9 w-9" : "h-11 w-11";
  const iconClass = size === "sm" ? "h-4 w-4" : "h-[18px] w-[18px]";

  const toneClass =
    tone === "overlay"
      ? "border border-white/25 bg-[#0F141B]/45 text-white hover:bg-[#0F141B]/65 backdrop-blur-xl shadow-sm"
      : "border border-[#CBD5E1] bg-white/85 text-[#465568] shadow-[0_4px_14px_rgba(70,85,104,0.08)] hover:bg-white dark:border-white/[0.14] dark:bg-white/[0.08] dark:text-white dark:shadow-none dark:hover:bg-white/[0.14] backdrop-blur-xl";

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={label}
      title={label}
      className={`group relative flex shrink-0 items-center justify-center rounded-full transition active:scale-95 ${sizeClass} ${toneClass} ${className}`}
    >
      {/* CSS dark: variant guarantees zero hydration mismatch or flash */}
      <Moon
        className={`${iconClass} block transition-transform duration-300 group-hover:-rotate-12 dark:hidden`}
        strokeWidth={1.8}
      />
      <Sun
        className={`${iconClass} hidden transition-transform duration-300 group-hover:rotate-45 dark:block`}
        strokeWidth={1.8}
      />
    </button>
  );
}
