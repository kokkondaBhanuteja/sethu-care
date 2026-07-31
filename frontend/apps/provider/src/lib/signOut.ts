import { getLastKnownDeviceToken, unregisterDeviceToken } from "../features/push/push.api";
import { useSession } from "../features/auth/session.store";

/**
 * THE sign-out entry point for this whole app — not `useSession.getState().signOut()` directly.
 *
 * Unregisters this device's push token BEFORE clearing the session, never after: `DELETE
 * /me/devices/{token}` is scoped to `/me/`, so it needs a still-valid session token to authorize the
 * call at all. Skipping this order — or skipping it entirely — leaves the FCM token still pointed at
 * a technician who is no longer signed in, and the next person to pick up this handset starts
 * receiving THEIR job notifications.
 *
 * Lives here rather than in `features/auth/session.store.ts` or `features/push/push.api.ts` because
 * it genuinely needs both, and features must not import sibling features (ENGINEERING-STANDARDS
 * Part 1.3/3.2) — this is the "shared by 2 features of one app, promote to the app layer" case, not
 * a feature reaching into another.
 *
 * Best-effort: a failed unregister (offline, already revoked, no device was ever registered) must
 * never block sign-out itself — staying signed in because a network call failed is worse than a
 * stale device row the server can still garbage-collect. It also covers `main.tsx`'s automatic
 * 401 sign-out, where the session token is already invalid and the unregister call is expected to
 * fail — harmless, since it is best-effort either way.
 */
export async function signOutAndUnregisterDevice(): Promise<void> {
  const deviceToken = getLastKnownDeviceToken();
  if (deviceToken) {
    await unregisterDeviceToken(deviceToken).catch(() => undefined);
  }
  await useSession.getState().signOut();
}
