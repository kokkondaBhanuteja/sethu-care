import { useSession } from "@sethu/core";

import { getLastKnownDeviceToken, unregisterDeviceToken } from "../features/push/push.api";

/**
 * THE sign-out entry point for this whole app — not `useSession.getState().signOut()` directly.
 *
 * Unregisters this device's push token BEFORE clearing the session, never after: `DELETE
 * /me/devices/{token}` is scoped to `/me/`, so it needs a still-valid session token to authorize the
 * call at all. Skipping this order — or skipping it entirely — leaves the FCM token still pointed at
 * a customer who is no longer signed in, and the next person to use this handset (a shared family
 * phone, a returned device) starts receiving THEIR booking notifications.
 *
 * Mirrors apps/provider/src/lib/signOut.ts's shape exactly (same ordering, same best-effort
 * rationale) — the ordering bug it guards against is identical in both apps, even though push is a
 * hard requirement there and a convenience here. Lives here rather than in
 * `features/push/push.api.ts` or relying on `@sethu/core`'s `useSession` alone because it genuinely
 * needs both, and features must not import sibling features (ENGINEERING-STANDARDS Part 1.3/3.2) —
 * this is the "shared by 2 features, promote to the app layer" case, not a feature reaching into
 * another. (Unlike apps/provider, this app has no app-local session store to also avoid importing —
 * `@sethu/core`'s `useSession` is used directly everywhere here, including `AccountScreen.tsx`.)
 *
 * Best-effort: a failed unregister (offline, already revoked, no device was ever registered) must
 * never block sign-out itself — staying signed in because a network call failed is worse than a
 * stale device row the server can still garbage-collect.
 */
export async function signOutAndUnregisterDevice(): Promise<void> {
  const deviceToken = getLastKnownDeviceToken();
  if (deviceToken) {
    await unregisterDeviceToken(deviceToken).catch(() => undefined);
  }
  await useSession.getState().signOut();
}
