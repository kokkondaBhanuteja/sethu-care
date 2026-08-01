import { registerDevice, unregisterDevice } from "@sethu/api-client";
import { currentPlatform } from "@sethu/core";

// THE ONLY DATA BOUNDARY for push. Both calls are scoped to /me/, so they require an authenticated
// session — the module-level interceptor configured in main.tsx attaches it, same as every other
// feature's calls.
//
// Mirrors apps/provider/src/features/push/push.api.ts byte-for-byte: the device registry
// (backend/internal/push) is role-agnostic — it keys on the caller's user id, not a role — so a
// customer registers exactly the same way a technician does. Kept as a second file rather than
// promoted to @sethu/core because promoting it would add a NEW dependency edge (@sethu/core would
// need @sethu/api-client, which it does not have today) for a ~30-line module with two consumers;
// see this feature's CLAUDE.md for the full reasoning.

// The last token this device successfully registered. Kept here, not in a store, because the ONE
// other consumer (src/lib/signOut.ts) needs it as a plain read at sign-out time, not as something a
// component subscribes to and re-renders on. Module-level rather than persisted: a fresh app launch
// re-registers anyway (see registerDeviceToken's comment), so nothing is lost by not surviving a
// reload.
let lastKnownDeviceToken: string | null = null;

export function getLastKnownDeviceToken(): string | null {
  return lastKnownDeviceToken;
}

/**
 * POSTs a device token for the current platform.
 *
 * Registration is keyed on the TOKEN server-side and is idempotent, and tokens rotate — so calling
 * this on every launch (not just the first grant) is correct, not wasteful.
 *
 * NEVER LOG `token`: it is a bearer credential for this device. Anyone who reads it can address a
 * push notification to this customer's handset.
 */
export async function registerDeviceToken(token: string): Promise<void> {
  lastKnownDeviceToken = token;
  await registerDevice({
    body: { platform: currentPlatform(), token },
    throwOnError: true,
  });
}

/**
 * DELETEs a device token. Sign-out calls this BEFORE clearing the session (src/lib/signOut.ts) —
 * the endpoint is under /me/, so it needs a still-valid session token to authorize the call at all.
 */
export async function unregisterDeviceToken(token: string): Promise<void> {
  await unregisterDevice({ path: { token }, throwOnError: true });
}
