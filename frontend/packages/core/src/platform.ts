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

// `document` is reached structurally rather than through the DOM lib, because this package compiles
// with `lib: ["ESNext"]` and `types: []` on purpose (see CLAUDE.md) — it must stay usable from a
// non-DOM environment. Same shape as webStorage() in session/storage.ts.
type DocumentLike = {
  documentElement: { dataset: Record<string, string> };
};

function documentLike(): DocumentLike | undefined {
  return (globalThis as { document?: DocumentLike }).document;
}

/**
 * Stamp `<html data-platform="ios|android|web">` once at boot. Idempotent.
 *
 * A no-op where there is no document (SSR, a node test) rather than a throw: failing to describe the
 * platform must never be what stops an app from starting.
 */
export function stampPlatform(): void {
  const target = documentLike();
  if (!target) return;
  target.documentElement.dataset.platform = currentPlatform();
}
