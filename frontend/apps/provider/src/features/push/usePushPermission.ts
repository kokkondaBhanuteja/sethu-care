import { useCallback, useEffect } from "react";
import { create } from "zustand";
import { App } from "@capacitor/app";
import { PushNotifications } from "@capacitor/push-notifications";
import type { PermissionState } from "@capacitor/core";
import { currentPlatform } from "@sethu/core";

export type PushPermissionStatus = "loading" | "granted" | "denied" | "prompt";

/**
 * Push is the ONLY routine channel by which work arrives — the per-job SMS was retired. A
 * technician who declined the OS prompt is invisible to dispatch with no symptom: they sit online
 * all day wondering why the phone is quiet, and nothing in the app tells them why. So the app blocks
 * rather than degrading — anything short of "granted" blocks, including "never asked" and the
 * transient "loading" state (native's `checkPermissions()` is async — see below), because a
 * technician whose real status is not yet known must not be treated as reachable.
 *
 * Pure and exported on its own so Task 10's availability switch can reuse the exact same rule the
 * blocking screen uses, rather than re-deriving "is this bad" from `status` a second way.
 *
 * NOTE: this governs the availability switch's "is this bad" question, NOT whether a route guard
 * should redirect. `RequirePushPermission` deliberately treats `"loading"` as a THIRD condition (wait,
 * neither render the guarded screen nor redirect) — see that file's comment for why folding "loading"
 * into "blocking" there caused CRITICAL-1.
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

function isNativePlatform(): boolean {
  return currentPlatform() !== "web";
}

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
 * this maps onto THIS hook's vocabulary, so "never asked" (`Notification.permission ===
 * "default"`) reaches `isBlockingPermission` as `"prompt"` and blocks exactly like native's "never
 * asked" does — the whole reason this reads the real signal instead of assuming "granted" (see the
 * hook's own doc comment below). Web's check is synchronous, so web never sees `"loading"` at all.
 */
function readWebPermissionStatus(): PushPermissionStatus {
  if (typeof Notification === "undefined") return "denied";
  return mapWebPermission(Notification.permission);
}

interface PushPermissionStoreState {
  status: PushPermissionStatus;
  refresh: () => Promise<void>;
  request: () => Promise<void>;
}

/**
 * THE SHARED STORE — CRITICAL FIX, read before touching this.
 *
 * This used to be a plain `useState` inside the hook, so `RequirePushPermission` and
 * `PushRequiredScreen` (and `TodayPage`) each held their OWN independent copy of "what is the
 * permission status right now". On native, `PushNotifications.checkPermissions()` is asynchronous,
 * so a fresh hook instance starts at some seed value and only learns the real answer after a round
 * trip. `RequirePushPermission` used to seed to `"prompt"` and read it on the FIRST render — before
 * that round trip resolved — and `<Navigate replace>` away, unmounting itself. `PushRequiredScreen`
 * then mounted ITS OWN hook instance, which resolved correctly to `"granted"`, but nothing was left
 * that would ever navigate the technician back: a technician who had genuinely granted permission
 * relaunching the app could never reach today's jobs again.
 *
 * A module-level zustand store fixes this by construction: every mounted hook instance reads and
 * writes the SAME `status`, so whichever instance's `checkPermissions()` resolves first updates the
 * value every other mounted consumer observes too — there is no second copy left to disagree.
 */
const usePushPermissionStore = create<PushPermissionStoreState>((set, get) => ({
  status: DEV_PUSH_BYPASS ? "granted" : isNativePlatform() ? "loading" : readWebPermissionStatus(),

  refresh: async () => {
    if (DEV_PUSH_BYPASS) return;
    if (isNativePlatform()) {
      let nextStatus: PushPermissionStatus;
      try {
        const result = await PushNotifications.checkPermissions();
        nextStatus = toPushPermissionStatus(result.receive);
      } catch (error) {
        // LATENT FIX: a REJECTED checkPermissions() (the push plugin is present but unconfigured —
        // no GoogleService-Info.plist/google-services.json yet, which is exactly this app's current
        // state) used to leave `status` stuck at "loading" forever, since nothing ever called
        // `set()`. `RequirePushPermission` waits on "loading" (by design, for CRITICAL-1 above), so
        // a rejection here used to hang the technician on a permanent blank screen — worse than the
        // bug that fix corrected: pre-fix, a stuck check at least landed on the push-required
        // screen, which has a button. Falling back to "prompt" instead routes there — the honest
        // state ("we cannot confirm you have permission") — and leaves an action to take.
        //
        // Logged so a misconfigured push plugin is visible somewhere, but NEVER a device token — a
        // rejected permission check carries no token to begin with, and nothing here reads one.
        console.error(
          'usePushPermission: checkPermissions() rejected; falling back to "prompt"',
          error,
        );
        nextStatus = "prompt";
      }
      set({ status: nextStatus });
      // IMPORTANT 2's fix: register() must run on EVERY check that resolves to "granted", not only
      // the moment `request()` itself flips the OS prompt to granted. Without this, a technician who
      // signs out (deleting their server-side device row) and signs back in already has OS-level
      // permission, so `request()` never runs again — no device row is ever recreated, and the
      // technician goes online invisibly. This also recovers a rotated iOS APNs token on the next
      // launch/resume, and repopulates `push.api.ts`'s module-level `lastKnownDeviceToken` (reset to
      // null on every fresh launch) so sign-out can actually unregister THIS technician's token
      // rather than leaving it live for whoever holds the handset next.
      //
      // Safe to call unconditionally: `PushNotifications.register()` only asks the OS/FCM for a
      // token and fires the `registration` event `usePushNotificationListeners.ts` already listens
      // for app-lifetime; that listener's POST is idempotent server-side (upsert keyed on token), so
      // calling this on every launch and every resume is cheap, not wasteful.
      if (nextStatus === "granted") await PushNotifications.register();
      return;
    }
    set({ status: readWebPermissionStatus() });
  },

  request: async () => {
    const currentStatus = get().status;
    if (DEV_PUSH_BYPASS || currentStatus === "denied") return;

    if (isNativePlatform()) {
      const result = await PushNotifications.requestPermissions();
      const nextStatus = toPushPermissionStatus(result.receive);
      set({ status: nextStatus });
      // register() is what actually asks the OS for a token and fires the 'registration' listener
      // (usePushNotificationListeners.ts) that POSTs it — requesting permission alone gets none.
      if (nextStatus === "granted") await PushNotifications.register();
      return;
    }

    if (typeof Notification === "undefined") return;
    const permission = await Notification.requestPermission();
    set({ status: mapWebPermission(permission) });
  },
}));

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
 *
 * ON NATIVE, `status` starts `"loading"` — `checkPermissions()` is async, and this hook has no
 * synchronous answer to give on first render. Consumers that redirect on a blocking permission
 * (`RequirePushPermission`) MUST treat `"loading"` as "wait", not as "blocking" — see that file.
 *
 * A REJECTED `checkPermissions()` falls back to `"prompt"`, never leaves `status` stuck at
 * `"loading"` — see the shared store's `refresh()` below. An unconfigured push plugin (no
 * GoogleService-Info.plist/google-services.json) is exactly the case that rejects rather than
 * resolves, and a permanent `"loading"` would leave `RequirePushPermission` waiting forever: a
 * blank screen with no affordance, worse than the CRITICAL-1 bug that fix corrected.
 */
export function usePushPermission(): UsePushPermissionResult {
  const isNative = isNativePlatform();
  const status = usePushPermissionStore((state) => state.status);
  const refresh = usePushPermissionStore((state) => state.refresh);
  const request = usePushPermissionStore((state) => state.request);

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

  const boundRequest = useCallback(() => request(), [request]);

  return { status, request: boundRequest, isBlocking: isBlockingPermission(status) };
}
