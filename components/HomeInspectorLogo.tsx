"use client";

type LogoVariant = "mark" | "wordmark" | "lockup";
type LogoTone = "auto" | "light" | "dark";

interface HomeInspectorLogoProps {
  variant?: LogoVariant;
  tone?: LogoTone;
  className?: string;
  alt?: string;
  priority?: boolean;
}

const ASSET_META: Record<
  LogoVariant,
  {
    lightSrc: string;
    darkSrc: string;
    width: number;
    height: number;
    defaultClass: string;
  }
> = {
  mark: {
    lightSrc: "/brand/homeinspector-mark-light.png",
    darkSrc: "/brand/homeinspector-mark-dark.png",
    width: 207,
    height: 120,
    defaultClass: "h-6 w-auto",
  },
  wordmark: {
    lightSrc: "/brand/homeinspector-wordmark-light.png",
    darkSrc: "/brand/homeinspector-wordmark-dark.png",
    width: 824,
    height: 122,
    defaultClass: "h-5 w-auto",
  },
  lockup: {
    lightSrc: "/brand/homeinspector-lockup-light.png",
    darkSrc: "/brand/homeinspector-lockup-dark.png",
    width: 1080,
    height: 144,
    defaultClass: "h-5 w-auto",
  },
};

/**
 * Automatically displays the dark-slate (#465568) PNG in Mode clair
 * and the crisp white PNG in Mode sombre via CSS dark: utilities (zero flash on reload).
 */
export default function HomeInspectorLogo({
  variant = "lockup",
  tone = "auto",
  className,
  alt = "HomeInspector",
  priority = false,
}: HomeInspectorLogoProps) {
  const meta = ASSET_META[variant];
  const sizeClasses = className || meta.defaultClass;
  const loading = priority ? "eager" : "lazy";

  if (tone === "light") {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={meta.lightSrc}
        alt={alt}
        width={meta.width}
        height={meta.height}
        loading={loading}
        decoding="async"
        className={`select-none object-contain ${sizeClasses}`}
      />
    );
  }

  if (tone === "dark") {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={meta.darkSrc}
        alt={alt}
        width={meta.width}
        height={meta.height}
        loading={loading}
        decoding="async"
        className={`select-none object-contain ${sizeClasses}`}
      />
    );
  }

  return (
    <span className="inline-flex shrink-0 items-center justify-center">
      {/* Mode clair: dark-slate #465568 PNG */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={meta.darkSrc}
        alt={alt}
        width={meta.width}
        height={meta.height}
        loading={loading}
        decoding="async"
        className={`block select-none object-contain dark:hidden ${sizeClasses}`}
      />
      {/* Mode sombre: white PNG */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={meta.lightSrc}
        alt={alt}
        width={meta.width}
        height={meta.height}
        loading={loading}
        decoding="async"
        className={`hidden select-none object-contain dark:block ${sizeClasses}`}
      />
    </span>
  );
}
