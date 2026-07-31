import { myProfile, setAvailability, updateLocation } from "@sethu/api-client";

import type { TechnicianStanding } from "../../lib/technicianStanding";

// THE ONLY DATA BOUNDARY for this feature. Screens and hooks call this; nothing else imports the
// generated SDK.
//
// This feature now owns GET /me/profile, decoupled from features/today/today.api.ts's job read —
// see that feature's CLAUDE.md. A technician who can see their jobs must see them even when this
// read fails, so the two are two independent queries, not one Promise.all.
//
// `standing`'s type is `../../lib/technicianStanding`'s `TechnicianStanding`, not a local alias —
// `features/account/` needs the exact same 3-value union, and the two used to duplicate it
// (`ProviderStanding` here, `AccountStanding` there) rather than share it, to dodge a
// sibling-feature import. See that file's own comment for why that duplication was the wrong call.

export interface AvailabilityData {
  online: boolean;
  standing: TechnicianStanding;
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
