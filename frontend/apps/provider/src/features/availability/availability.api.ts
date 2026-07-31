import { myProfile, setAvailability, updateLocation } from "@sethu/api-client";

// THE ONLY DATA BOUNDARY for this feature. Screens and hooks call this; nothing else imports the
// generated SDK.
//
// This feature now owns GET /me/profile, decoupled from features/today/today.api.ts's job read —
// see that feature's CLAUDE.md. A technician who can see their jobs must see them even when this
// read fails, so the two are two independent queries, not one Promise.all.

/**
 * Mirrors GET /me/profile's `standing` field exactly: `ACTIVE` / `SUSPENDED` / `BLOCKED`,
 * deliberately no reason code and no note (the backend keeps those operator-side only — see
 * `backend/internal/providerops/standing.go`'s `standingSnapshot`). The UI has enough to decide
 * whether to allow going online, not enough — and not meant to have enough — to explain why.
 */
export type ProviderStanding = "ACTIVE" | "SUSPENDED" | "BLOCKED";

export interface AvailabilityData {
  online: boolean;
  standing: ProviderStanding;
}

/**
 * GET /me/profile, narrowed to what this feature owns. A missing `standing` on the wire (huma's
 * FieldsOptionalByDefault) defaults to `ACTIVE` — the same "nothing stands against this technician"
 * default the backend itself uses when a provider has never been acted on (see
 * `standingForUpdate` in `providerops/standing.go`).
 */
export async function fetchAvailability(): Promise<AvailabilityData> {
  const response = await myProfile({ throwOnError: true });
  return {
    online: response.data?.online ?? false,
    standing: response.data?.standing ?? "ACTIVE",
  };
}

/** POST /me/availability. Returns the server's echoed value, which the caller trusts once the
 *  round trip lands — see useAvailability.ts's optimistic update. */
export async function postAvailability(online: boolean): Promise<boolean> {
  const response = await setAvailability({ throwOnError: true, body: { online } });
  return response.data?.online ?? online;
}

/**
 * POST /me/location. Deliberately returns nothing for the caller to branch on: a failed write has
 * nothing useful to surface to a technician mid-shift, and the next GPS tick simply tries again
 * once the throttle window passes — see useOnlineLocation.ts.
 */
export async function postLocation(lat: number, lng: number): Promise<void> {
  await updateLocation({ throwOnError: true, body: { lat, lng } });
}
