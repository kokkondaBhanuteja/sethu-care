import { useCallback, useEffect } from "react";
import { create } from "zustand";
import { App } from "@capacitor/app";
import { PushNotifications } from "@capacitor/push-notifications";
import type { PermissionState } from "@capacitor/core";
import { currentPlatform } from "@sethu/core";

/**
 * THE CRITICAL DIFFERENCE FROM apps/provider/src/features/push/usePushPermission.ts.
 *
 * For a technician, push is the ONLY channel a job arrives on, so that hook's status BLOCKS the rest
 * of the app until it resolves to "granted". None of that applies here: a customer books, watches the
 * live-booking screen, and gets SMS — push is a CONVENIENCE layered on top, never a gate. So this
 * hook has no `isBlocking`, no `DEV_PUSH_BYPASS` (there is nothing to bypass, since nothing blocks),
 * and no route guard consumes it. The one consumer is `PushOptInPrompt.tsx`, which shows a soft,
 * dismissible nudge on the live-booking screen — never a full-screen requirement.
 *
 * "unavailable" is a status NATIVE NEVER REPORTS. `@capacitor/push-notifications` v7 ships no web
 * implementation at all (no service worker, no VAPID keys), so a browser tab genuinely cannot
 * receive a push from this app regardless of what the DOM Notification API would say. Rather than
 * ask the browser's own permission (as apps/provider's hook does, because for a technician SOMETHING
 * must answer "can this reach them") and let a customer "grant" a permission that can never actually
 * deliver anything, this hook reports "unavailable" on web and never asks — the honest answer, and
 * the reason `PushOptInPrompt` renders nothing at all on web (see that file, and this feature's
 * CLAUDE.md).
 */
export type PushPermissionStatus = "unavailable" | "loading" | "granted" | "denied" | "prompt";

function isNativePlatform(): boolean {
  return currentPlatform() !== "web";
}

// Capacitor reports a fourth value, "prompt-with-rationale" (Android, after one refusal but before
// "don't ask again") — folded into "prompt" since nothing here needs to tell the two apart.
function toPushPermissionStatus(receive: PermissionState): PushPermissionStatus {
  if (receive === "granted") return "granted";
  if (receive === "denied") return "denied";
  return "prompt";
}

interface PushPermissionStoreState {
  status: PushPermissionStatus;
  refresh: () => Promise<void>;
  request: () => Promise<void>;
}

/**
 * Module-level store, not a per-hook `useState` — mirrors the fix in apps/provider's version of this
 * hook (see that file's own comment on why a per-instance copy can disagree with another mounted
 * instance). Only one component consumes this today (`PushOptInPrompt`), but the shared store costs
 * nothing and avoids re-introducing that bug class if a second consumer is ever added.
 */
const usePushPermissionStore = create<PushPermissionStoreState>((set, get) => ({
  status: isNativePlatform() ? "loading" : "unavailable",

  refresh: async () => {
    if (!isNativePlatform()) return; // "unavailable" never changes on web — see the file comment.

    let nextStatus: PushPermissionStatus;
    try {
      const result = await PushNotifications.checkPermissions();
      nextStatus = toPushPermissionStatus(result.receive);
    } catch (error) {
      // A REJECTED checkPermissions() (push plugin present but unconfigured) must fall back to
      // "prompt", never hang at "loading" forever — mirrors the fix in apps/provider's hook. Nothing
      // here GATES on "loading" the way that app's route guard does, so a permanently-stuck value
      // would just mean the opt-in nudge never renders — quieter than provider's failure mode, but
      // still wrong, since "prompt" is the state that lets the customer actually try.
      console.error(
        'usePushPermission: checkPermissions() rejected; falling back to "prompt"',
        error,
      );
      nextStatus = "prompt";
    }
    set({ status: nextStatus });
    // Registration is idempotent server-side (upsert keyed on token), so calling it on every check
    // that resolves to "granted" — not only inside request()'s own grant transition — is cheap. This
    // is what recovers a rotated token on relaunch and repopulates push.api.ts's module-level
    // `lastKnownDeviceToken` so sign-out can unregister THIS customer's device rather than leaving a
    // stale row for whoever holds the handset next.
    if (nextStatus === "granted") await PushNotifications.register();
  },

  request: async () => {
    if (!isNativePlatform()) return; // No browser prompt to trigger — see the file comment.
    const currentStatus = get().status;
    // Nothing left to ask for: iOS never re-shows a declined prompt in-app, and Android behaves the
    // same once "don't ask again" is chosen. PushOptInPrompt already never renders once denied, so
    // this is a defensive no-op, not the primary guard.
    if (currentStatus === "denied") return;

    const result = await PushNotifications.requestPermissions();
    const nextStatus = toPushPermissionStatus(result.receive);
    set({ status: nextStatus });
    if (nextStatus === "granted") await PushNotifications.register();
  },
}));

export interface UsePushPermissionResult {
  status: PushPermissionStatus;
  /** Triggers the native prompt. A no-op on web and once already "denied". */
  request: () => Promise<void>;
}

/**
 * The customer's push-permission status and how to move it forward — SOFT, never a gate. See the
 * file's top comment for how this differs from the technician app's hook of the same name.
 *
 * Re-checked on every mount and again on every app resume (native only — there is no web analogue
 * here, since web never leaves "unavailable"), because permission can change outside this app (OS
 * Settings) while it is backgrounded.
 */
export function usePushPermission(): UsePushPermissionResult {
  const isNative = isNativePlatform();
  const status = usePushPermissionStore((state) => state.status);
  const refresh = usePushPermissionStore((state) => state.refresh);
  const request = usePushPermissionStore((state) => state.request);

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

  const boundRequest = useCallback(() => request(), [request]);

  return { status, request: boundRequest };
}
