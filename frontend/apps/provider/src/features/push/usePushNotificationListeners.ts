import { useEffect } from "react";
import { useNavigate } from "react-router";
import { PushNotifications } from "@capacitor/push-notifications";
import { currentPlatform } from "@sethu/core";

import { PROVIDER_ROUTES } from "../../routes/routes.constants";
import { registerDeviceToken } from "./push.api";

/**
 * Reads `data.booking_id` off a tapped notification's payload. `notification.data` arrives typed
 * `any` from the plugin (it is a native bridge boundary) — narrowed here, immediately, rather than
 * letting `any` leak into the navigate call. Matches the field name backend/internal/push/fcm.go's
 * FCMSender actually sends: `{"booking_id": ...}` in the FCM `data` block.
 *
 * Exported (rather than kept module-private) specifically so this narrowing is testable on its own
 * — a malformed or missing `booking_id` must fail closed (no navigation), not throw or navigate to
 * `/jobs/undefined`, and that is worth pinning independent of the native listener around it.
 */
export function readBookingId(data: unknown): string | null {
  if (typeof data !== "object" || data === null) return null;
  const bookingId = (data as { booking_id?: unknown }).booking_id;
  return typeof bookingId === "string" && bookingId.length > 0 ? bookingId : null;
}

/**
 * The app-lifetime push wiring: mounted ONCE, from App.tsx, alongside session hydration — not per
 * route, unlike `usePushPermission`. These two native listeners are a property of the running app,
 * not of whichever screen happens to be on screen, so attaching/detaching them on every navigation
 * would be churn for no benefit (and a real risk: a notification tapped in the instant between one
 * route's cleanup and the next mount would silently do nothing).
 *
 * - `registration` — POSTs the token. Fires once per `PushNotifications.register()` call
 *   (usePushPermission's `request`) and again whenever the OS rotates the token; registration is
 *   idempotent and keyed on the token server-side, so every firing is safe to send as-is.
 * - `pushNotificationActionPerformed` — the technician tapped the notification. Navigates straight
 *   to the job it names rather than dropping them on "today" to go find it themselves.
 *
 * ON WEB, this is a no-op by construction: `PushNotifications`'s web implementation never fires
 * either event (there is no native push to register for or tap), so both listeners simply sit idle.
 */
export function usePushNotificationListeners(): void {
  const navigate = useNavigate();
  const isNative = currentPlatform() !== "web";

  useEffect(() => {
    if (!isNative) return undefined;

    let registrationHandle: { remove: () => Promise<void> } | undefined;
    let actionHandle: { remove: () => Promise<void> } | undefined;
    let cancelled = false;

    void PushNotifications.addListener("registration", (token) => {
      // Best-effort: a failed POST here is not the safety mechanism — RequirePushPermission's
      // redirect (driven by the OS permission itself) is what actually keeps an unreachable
      // technician off the availability switch, not this call succeeding.
      void registerDeviceToken(token.value).catch(() => undefined);
    }).then((handle) => {
      if (cancelled) {
        void handle.remove();
        return;
      }
      registrationHandle = handle;
    });

    void PushNotifications.addListener("pushNotificationActionPerformed", (action) => {
      const bookingId = readBookingId(action.notification.data);
      if (bookingId) void navigate(PROVIDER_ROUTES.job(bookingId));
    }).then((handle) => {
      if (cancelled) {
        void handle.remove();
        return;
      }
      actionHandle = handle;
    });

    return () => {
      cancelled = true;
      void registrationHandle?.remove();
      void actionHandle?.remove();
    };
  }, [isNative, navigate]);
}
