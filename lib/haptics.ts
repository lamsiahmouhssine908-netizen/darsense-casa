export type HapticPattern = "tap" | "success" | "capture";

const HAPTIC_PATTERNS: Record<HapticPattern, number | number[]> = {
  tap: 12,
  capture: [18, 28, 12],
  success: [16, 40, 26],
};

/**
 * Safely triggers tactile feedback via the Web Vibration API when supported.
 * Silent no-op on desktop browsers and iOS Safari where navigator.vibrate is unavailable.
 */
export function triggerHaptic(pattern: HapticPattern): void {
  if (typeof navigator === "undefined" || typeof navigator.vibrate !== "function") {
    return;
  }
  try {
    navigator.vibrate(HAPTIC_PATTERNS[pattern]);
  } catch {
    // Silent no-op when blocked or unsupported
  }
}
