import { useEffect, useRef, useState } from "react";
import { App } from "@capacitor/app";
import { Geolocation } from "@capacitor/geolocation";
import type { PermissionState } from "@capacitor/core";
import { currentPlatform } from "@sethu/core";

import { LOCATION_WRITE_THROTTLE_MS } from "./availability.constants";
import { postLocation } from "./availability.api";

export type LocationPermissionStatus = "granted" | "denied" | "prompt";

/**
 * Whether to hold a location watch right now.
 *
 * PURE, so the rule is testable without a plugin — and so the trigger is stated in one place
 * rather than implied by an effect's dependency array.
 *
 * THE CORRECTION THAT MAKES THIS FEATURE WORK AT ALL: the trigger is ONLINE and FOREGROUNDED, not
 * "a job is active". The population dispatch ranks is the idle online technician — someone
 * waiting, with no job (`backend/db/queries/dispatch.sql`'s `ListDispatchCandidates` orders by
 * `COALESCE(located.metres, 1e12) ASC` first). Tying updates to an active job would leave
 * `last_lat`/`last_lng` stale for exactly the technicians being ranked, and it would fail silently
 * — the plugin ships, the permission prompt appears, and dispatch still ranks on nothing.
 *
 * Foreground only, on purpose: background location needs store-review justification on both
 * platforms, drains battery, and means continuously tracking a salaried employee through their
 * shift. Denied or undecided permission degrades honestly — no fix, no ranking signal, exactly
 * today's behaviour, never worse.
 */
export function shouldTrackLocation(
  online: boolean,
  appActive: boolean,
  permission: LocationPermissionStatus,
): boolean {
  return online && appActive && permission === "granted";
}

function toLocationPermissionStatus(state: PermissionState): LocationPermissionStatus {
  if (state === "granted") return "granted";
  if (state === "denied") return "denied";
  return "prompt";
}

/**
 * Starts a foreground location watch exactly while `shouldTrackLocation` says to, and clears it the
 * moment any input changes — no watch survives past the condition that justified it.
 *
 * ON WEB: permission is reported "denied" unconditionally and `@capacitor/geolocation` is never
 * touched — see this feature's CLAUDE.md for why (no resume-driven native permission model to
 * observe, and no dispatch benefit to a browser tab's approximate location standing in for a
 * technician's real one). `shouldTrackLocation` is still what decides this; the web build simply
 * never satisfies its permission input.
 */
export function useOnlineLocation(online: boolean): void {
  const isNative = currentPlatform() !== "web";
  const [appActive, setAppActive] = useState(true);
  const [permission, setPermission] = useState<LocationPermissionStatus>("denied");
  const lastWriteAtRef = useRef(0);

  // Checked on mount and re-checked on resume — permission can change in OS Settings while the app
  // is backgrounded, mirroring usePushPermission's own resume re-check.
  useEffect(() => {
    if (!isNative) return undefined;
    let cancelled = false;

    const refreshPermission = () => {
      void Geolocation.checkPermissions().then((result) => {
        if (!cancelled) setPermission(toLocationPermissionStatus(result.location));
      });
    };
    refreshPermission();

    let removeResume: (() => void) | undefined;
    let removePause: (() => void) | undefined;
    void App.addListener("resume", () => {
      setAppActive(true);
      refreshPermission();
    }).then((handle) => {
      if (cancelled) {
        void handle.remove();
        return;
      }
      removeResume = () => void handle.remove();
    });
    void App.addListener("pause", () => setAppActive(false)).then((handle) => {
      if (cancelled) {
        void handle.remove();
        return;
      }
      removePause = () => void handle.remove();
    });

    return () => {
      cancelled = true;
      removeResume?.();
      removePause?.();
    };
  }, [isNative]);

  // Requests permission the moment the technician goes online — native only. Unlike push
  // (usePushPermission), there is no separate explanation screen: going online already says why,
  // and a decline here only means "no ranking signal", never "blocked" — see shouldTrackLocation.
  useEffect(() => {
    if (!isNative || !online || permission !== "prompt") return;
    void Geolocation.requestPermissions().then((result) => {
      setPermission(toLocationPermissionStatus(result.location));
    });
  }, [isNative, online, permission]);

  useEffect(() => {
    if (!shouldTrackLocation(online, appActive, permission)) return undefined;

    let watchId: string | undefined;
    let cancelled = false;

    void Geolocation.watchPosition({ enableHighAccuracy: false }, (position) => {
      if (cancelled || !position) return;
      const now = Date.now();
      if (now - lastWriteAtRef.current < LOCATION_WRITE_THROTTLE_MS) return;
      lastWriteAtRef.current = now;
      // Best-effort: see postLocation's own comment for why a failed write has nowhere to go.
      void postLocation(position.coords.latitude, position.coords.longitude).catch(() => undefined);
    }).then((id) => {
      if (cancelled) {
        void Geolocation.clearWatch({ id });
        return;
      }
      watchId = id;
    });

    return () => {
      cancelled = true;
      if (watchId) void Geolocation.clearWatch({ id: watchId });
    };
  }, [online, appActive, permission]);
}
