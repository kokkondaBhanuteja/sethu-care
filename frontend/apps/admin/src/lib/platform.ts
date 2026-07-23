import { Capacitor } from "@capacitor/core";

/**
 * The runtime surface, resolved once at boot. `Capacitor.getPlatform()` returns "ios" / "android"
 * inside the native WebView and "web" in a browser (including `pnpm dev` and the E2E bundles).
 *
 * The value is stamped on `<html data-platform>` so CSS can give each platform its native chrome —
 * the iOS Liquid Glass tab bar, the Android Material bar — from one component, and so the E2E and
 * Storybook surfaces (which are "web") keep the neutral bar the visual tests assert against.
 */
export type Platform = "ios" | "android" | "web";

export function currentPlatform(): Platform {
  const platform = Capacitor.getPlatform();
  return platform === "ios" || platform === "android" ? platform : "web";
}

/** Stamp `<html data-platform="ios|android|web">` once at boot. Idempotent. */
export function stampPlatform(): void {
  document.documentElement.dataset.platform = currentPlatform();
}
