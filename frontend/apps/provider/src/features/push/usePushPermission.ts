import { useCallback, useEffect, useState } from "react";
import { App } from "@capacitor/app";
import { PushNotifications } from "@capacitor/push-notifications";
import type { PermissionState } from "@capacitor/core";
import { currentPlatform } from "@sethu/core";

export type PushPermissionStatus = "granted" | "denied" | "prompt";

/**
 * Push is the ONLY routine channel by which work arrives — the per-job SMS was retired. A
 * technician who declined the OS prompt is invisible to dispatch with no symptom: they sit online
 * all day wondering why the phone is quiet, and nothing in the app tells them why. So the app blocks
 * rather than degrading — anything short of "granted" blocks, including "never asked", because a
 * technician who has not yet decided is exactly as unreachable as one who said no.
 *
 * Pure and exported on its own so Task 10's availability switch can reuse the exact same rule the
 * blocking screen uses, rather than re-deriving "is this bad" from `status` a second way.
 */
export function isBlockingPermission(status: PushPermissionStatus): boolean {
  return status !== "granted";
}

/**
 * DEV ESCAPE HATCH ONLY — never a production path.
 *
 * `import.meta.env.DEV` is a compile-time constant Vite hard-codes to `false` in every production
 * build (`vite build`), so this whole branch is dead code — and provably so, not just by
 * convention — in anything that ships; it can only ever be `true` under `vite dev`. The second half
 * means even a local dev server shows the REAL, now-blocking web screen by default (so the gate
 * itself stays exercised and visible during development, per the review that reversed this hook's
 * web behaviour — see below), and only a developer who explicitly opts in via a `.env.local` (never
 * committed) skips it, to keep `pnpm dev` from wedging behind a browser permission prompt while
 * working on something unrelated. No consumer of this hook ever sees this flag directly — only
 * `status`/`isBlocking`, exactly as documented.
 */
const DEV_PUSH_BYPASS = import.meta.env.DEV && import.meta.env.VITE_PUSH_DEV_BYPASS === "true";

// Capacitor reports a fourth value, "prompt-with-rationale" (Android, after one refusal but before
// "don't ask again") — it still has not been decided either way, so it folds into "prompt" rather
// than becoming a state Task 10 and this screen would both have to know about.
function toPushPermissionStatus(receive: PermissionState): PushPermissionStatus {
  if (receive === "granted") return "granted";
  if (receive === "denied") return "denied";
  return "prompt";
}

/** Maps the DOM's own three-value `NotificationPermission` onto this hook's vocabulary — shared by
 *  the initial read and by `request()`'s result, so both go through one mapping. */
function mapWebPermission(permission: NotificationPermission): PushPermissionStatus {
  if (permission === "granted") return "granted";
  if (permission === "denied") return "denied";
  return "prompt";
}

/**
 * Reads the browser's OWN Notification permission — mirrors
 * apps/admin/src/features/settings/useNotificationPermission.ts's `readBrowserPermission`
 * (lines 20-27): a missing `Notification` API (an older embedded WebView, or a non-secure origin)
 * is indistinguishable from a refusal as far as a technician is concerned, so it is treated as one
 * rather than assumed to be fine. Unlike that hook's two-bucket vocabulary (ok/permissionDenied),
 * this maps onto THIS hook's three states, so "never asked" (`Notification.permission ===
 * "default"`) reaches `isBlockingPermission` as `"prompt"` and blocks exactly like native's "never
 * asked" does — the whole reason this reads the real signal instead of assuming "granted" (see the
 * hook's own doc comment below).
 */
function readWebPermissionStatus(): PushPermissionStatus {
  if (typeof Notification === "undefined") return "denied";
  return mapWebPermission(Notification.permission);
}

export interface UsePushPermissionResult {
  status: PushPermissionStatus;
  /** Triggers the OS/browser prompt. A no-op once `status` is already "denied" — see
   *  PushRequiredScreen, which switches to `openAppSettings` instead once that has happened (native
   *  only; web has no reliable settings deep link either — see push.settings.ts). */
  request: () => Promise<void>;
  isBlocking: boolean;
}

/**
 * The permission gate: what it is right now, and how to move it forward.
 *
 * ON WEB: THIS BLOCKS, the same as native — reversed from this hook's first version after review.
 * `@capacitor/push-notifications` v7 ships NO web implementation at all: no service worker, no
 * VAPID keys, no web-push branch anywhere in this repo. A web technician genuinely cannot receive a
 * job by push, full stop. This app is not dev-only on web either — `apps/provider/CLAUDE.md`'s
 * DEPLOYMENT RISK section plans for a technician re-opening `/account` from a home-screen bookmark
 * in a mobile browser — so reporting "granted" there was not sidestepping an unsatisfiable
 * requirement, it was silently reintroducing the exact "online all day, invisible to dispatch, no
 * symptom" failure this whole gate exists to prevent.
 *
 * The web status comes from the REAL browser `Notification` permission (`readWebPermissionStatus`),
 * not a hardcoded assumption in either direction — a technician (or developer) who has genuinely
 * granted browser notifications is not re-blocked for no reason, but the default ("never asked")
 * still blocks, same as native. `DEV_PUSH_BYPASS` (above) is the one explicit, non-default,
 * non-production escape hatch for local development.
 */
export function usePushPermission(): UsePushPermissionResult {
  const isNative = currentPlatform() !== "web";
  const [status, setStatus] = useState<PushPermissionStatus>(() => {
    if (DEV_PUSH_BYPASS) return "granted";
    return isNative ? "prompt" : readWebPermissionStatus();
  });

  const refresh = useCallback(async () => {
    if (DEV_PUSH_BYPASS) return;
    if (isNative) {
      const result = await PushNotifications.checkPermissions();
      setStatus(toPushPermissionStatus(result.receive));
      return;
    }
    setStatus(readWebPermissionStatus());
  }, [isNative]);

  // Checked on mount, and re-checked below on every resume (native) / focus (web) — permission can
  // change OUTSIDE this app (Settings, or the browser's own site-permissions panel) while it is
  // backgrounded or simply not the focused tab.
  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (!isNative) return undefined;
    let removeListener: (() => void) | undefined;
    let cancelled = false;
    void App.addListener("resume", () => void refresh()).then((handle) => {
      if (cancelled) {
        void handle.remove();
        return;
      }
      removeListener = () => void handle.remove();
    });
    return () => {
      cancelled = true;
      removeListener?.();
    };
  }, [isNative, refresh]);

  // Web's analogue of "resume": there is no app-background signal on the web platform, but a
  // browser's notification permission can still change in its own site-settings panel while this
  // tab sits unfocused — `window.addEventListener("focus", ...)` is the same re-check trigger
  // apps/admin/src/features/settings/useNotificationPermission.ts already uses for exactly this.
  useEffect(() => {
    if (isNative || typeof window === "undefined") return undefined;
    const onFocus = () => void refresh();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [isNative, refresh]);

  const request = useCallback(async () => {
    if (DEV_PUSH_BYPASS || status === "denied") return;

    if (isNative) {
      const result = await PushNotifications.requestPermissions();
      const nextStatus = toPushPermissionStatus(result.receive);
      setStatus(nextStatus);
      // register() is what actually asks the OS for a token and fires the 'registration' listener
      // (usePushNotificationListeners.ts) that POSTs it — requesting permission alone gets none.
      if (nextStatus === "granted") await PushNotifications.register();
      return;
    }

    if (typeof Notification === "undefined") return;
    const permission = await Notification.requestPermission();
    setStatus(mapWebPermission(permission));
  }, [isNative, status]);

  return { status, request, isBlocking: isBlockingPermission(status) };
}
