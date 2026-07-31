import { myCashPosition } from "@sethu/api-client";

import { toCashPosition } from "./account.api.map";
import type { CashPosition } from "./account.types";

// THE ONLY DATA BOUNDARY for this feature. Screens and hooks call this; nothing else imports the
// generated SDK.
//
// GET /me/profile (online/standing) is NOT read here. features/availability/useAvailability.ts
// already owns that query — see this feature's CLAUDE.md and pages/AccountPage.tsx, which composes
// both rather than this feature adding a second subscription to the same data.

/**
 * GET /me/cash, mapped to what the account screen renders.
 *
 * `technicianName` is threaded through to `toCashPosition` so the self-deposit suppression (see
 * account.api.map.ts's `resolveReceiverName`) applies at the one place this feature turns the wire
 * response into screen data — callers never see an unsuppressed name and then have to remember to
 * suppress it themselves.
 */
export async function fetchCashPosition(technicianName: string | null): Promise<CashPosition> {
  const response = await myCashPosition({ throwOnError: true });
  return toCashPosition(response.data ?? {}, technicianName);
}
