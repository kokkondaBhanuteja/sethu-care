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

// Capacitor reports a fourth value, "prompt-with-rationale" (Android, after one refusal but before
// "don't ask again") — it still has not been decided either way, so it folds into "prompt" rather
// than becoming a state Task 10 and this screen would both have to know about.
function toPushPermissionStatus(receive: PermissionState): PushPermissionStatus {
  if (receive === "granted") return "granted";
  if (receive === "denied") return "denied";
  return "prompt";
}

export interface UsePushPermissionResult {
  status: PushPermissionStatus;
  /** Triggers the OS prompt. A no-op once `status` is already "denied" — see PushRequiredScreen,
   *  which switches to `openAppSettings` instead once that has happened. */
  request: () => Promise<void>;
  isBlocking: boolean;
}

/**
 * The permission gate: what it is right now, and how to move it forward.
 *
 * ON WEB: reports "granted" unconditionally (never blocking). There is no OS push permission to ask
 * for on the web build and no native delivery channel at all — `PushNotifications.checkPermissions`
 * has no meaningful answer to give. Blocking the web build behind a permission it can never satisfy
 * would make local dev, Storybook's harness and any web-hosted preview permanently stuck on this
 * screen. A declined prompt is only a real event on the native builds this hook can otherwise
 * observe, so those are the only ones it can ever block.
 */
export function usePushPermission(): UsePushPermissionResult {
  const isNative = currentPlatform() !== "web";
  const [status, setStatus] = useState<PushPermissionStatus>(isNative ? "prompt" : "granted");

  const refresh = useCallback(async () => {
    if (!isNative) return;
    const result = await PushNotifications.checkPermissions();
    setStatus(toPushPermissionStatus(result.receive));
  }, [isNative]);

  // Checked on mount, and re-checked below on every resume — permission can change in Settings
  // while the app is backgrounded, and that is the one moment this app can observe it happening.
  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Re-checks on resume, since permission changes OUTSIDE the app — a technician who backgrounds
  // this screen, flips notifications on in Settings, and comes back must not still be blocked.
  // `usePushNotificationListeners` owns the other two native listeners (registration,
  // notification-tap); this is the one that belongs here, next to the state it updates.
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

  const request = useCallback(async () => {
    if (!isNative || status === "denied") return;
    const result = await PushNotifications.requestPermissions();
    const nextStatus = toPushPermissionStatus(result.receive);
    setStatus(nextStatus);
    // register() is what actually asks the OS for a token and fires the 'registration' listener
    // (usePushNotificationListeners.ts) that POSTs it — requesting permission alone gets none.
    if (nextStatus === "granted") await PushNotifications.register();
  }, [isNative, status]);

  return { status, request, isBlocking: isBlockingPermission(status) };
}
