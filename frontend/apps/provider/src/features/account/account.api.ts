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
 * No technician name is threaded through any more: the self-deposit suppression (see
 * account.api.map.ts's `resolveReceiverName`) now happens server-side, in
 * `ListTechnicianDeposits` (`backend/db/queries/ledger.sql`), by comparing ids rather than names.
 */
export async function fetchCashPosition(): Promise<CashPosition> {
  const response = await myCashPosition({ throwOnError: true });
  return toCashPosition(response.data ?? {});
}
