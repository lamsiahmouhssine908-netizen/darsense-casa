"use client";

type LogoVariant = "mark" | "wordmark" | "lockup";
type LogoTone = "auto" | "light" | "dark";

interface HomePulseLogoProps {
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
    lightSrc: "/brand/homepulse-mark-light.png",
    darkSrc: "/brand/homepulse-mark-dark.png",
    width: 434,
    height: 251,
    defaultClass: "h-6 w-auto",
  },
  wordmark: {
    lightSrc: "/brand/homepulse-wordmark-light.png",
    darkSrc: "/brand/homepulse-wordmark-dark.png",
    width: 822,
    height: 132,
    defaultClass: "h-5 w-auto",
  },
  lockup: {
    lightSrc: "/brand/homepulse-lockup-light.png",
    darkSrc: "/brand/homepulse-lockup-dark.png",
    width: 1146,
    height: 159,
    defaultClass: "h-6 w-auto",
  },
};

/**
 * Automatically displays the dark-slate (#465568) PNG in Mode clair
 * and the crisp white PNG in Mode sombre via CSS dark: utilities (zero flash on reload).
 */
export default function HomePulseLogo({
  variant = "lockup",
  tone = "auto",
  className,
  alt = "HomePulse",
  priority = false,
}: HomePulseLogoProps) {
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
