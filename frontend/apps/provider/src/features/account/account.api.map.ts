import type { CashDepositResponse, MyCashOutputBody } from "@sethu/api-client";
import { formatRupeeString } from "@sethu/domain";

import type { CashDeposit, CashPosition } from "./account.types";

// PURE mappers: wire shapes in, screen shapes out, no I/O — mirrors today.api.map.ts. Kept separate
// from account.api.ts so the narrowing rules (including the self-deposit suppression below) can be
// read and tested without a transport.
//
// THE SLICE 1 BUG THIS EXISTS TO PREVENT. paiseToRupeeString is the SEND format ("599.00", no
// symbol); it was used for DISPLAY on four screens and no gate caught it. /me/cash's money fields
// arrive pre-formatted as bare decimal strings from the server, so every one of them goes through
// formatRupeeString here — never rendered verbatim, never routed through paiseToRupeeString (which
// this feature has no reason to import at all).

/** A short, locale-neutral date — "31 Jul 2026" in English, the local equivalent elsewhere. Locale
 *  left `undefined` so a Hindi or Telugu reader does not get an English month name baked in. */
const depositDateFormatter = new Intl.DateTimeFormat(undefined, {
  day: "numeric",
  month: "short",
  year: "numeric",
});

function formatDepositDate(value: string | undefined): string {
  if (!value) return "";
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? "" : depositDateFormatter.format(parsed);
}

/**
 * Narrows a possibly-absent receiver name to `null`.
 *
 * The self-deposit case this used to compare names for client-side (a technician handing cash to
 * themselves, which the backend used to report honestly as "received by <the technician's own
 * name>") is now suppressed at the SOURCE: `ListTechnicianDeposits`
 * (`backend/db/queries/ledger.sql`, backend commit `dd65916`) blanks `received_by_name` on the
 * server whenever `actor_user_id = technician_id`, comparing by id rather than by name. That fixed
 * two things a client-side name comparison could never fully guarantee: it no longer depends on the
 * session carrying the technician's own name at all, and it can no longer misfire for an admin who
 * genuinely shares a technician's name (a client-side string match had no way to tell "same person"
 * from "same name").
 *
 * DO NOT reintroduce a client-side name comparison here. `!receivedByName` alone already covers
 * both cases the backend now blanks the field for (no actor recorded at all, and a self-deposit) —
 * see `ListTechnicianDeposits`'s own comment for the exact two cases and `account.api.map.test.ts`
 * for the pinned "empty string renders no receiver" behaviour.
 */
export function resolveReceiverName(receivedByName: string | undefined): string | null {
  if (!receivedByName) return null;
  return receivedByName;
}

/**
 * One clearing-log row, or null when the row cannot prove anything.
 *
 * A CLEARING WITH NO TIMESTAMP PROVES NOTHING, which is the entire point of this log — it exists so
 * a technician can show later that a specific amount was handed over on a specific day, and an
 * undated row cannot do that. `booking_id` is required too: without it the row has no stable React
 * key and nothing to distinguish it from another deposit of the same amount on the same day.
 */
function toCashDeposit(raw: CashDepositResponse): CashDeposit | null {
  if (!raw.booking_id || !raw.deposited_at) return null;

  return {
    bookingId: raw.booking_id,
    amountLabel: formatRupeeString(raw.amount ?? "0"),
    depositedAt: formatDepositDate(raw.deposited_at),
    receivedByName: resolveReceiverName(raw.received_by_name),
  };
}

/**
 * GET /me/cash, narrowed to what this screen renders.
 *
 * Absent money fields default to "0" rather than blank: a technician with nothing collected yet
 * should read "₹0.00", not a blank space that could be mistaken for a broken screen.
 */
export function toCashPosition(raw: MyCashOutputBody): CashPosition {
  return {
    outstandingLabel: formatRupeeString(raw.outstanding ?? "0"),
    collectedLabel: formatRupeeString(raw.collected ?? "0"),
    depositedLabel: formatRupeeString(raw.deposited ?? "0"),
    deposits: (raw.recent_deposits ?? [])
      .map((deposit) => toCashDeposit(deposit))
      .filter((deposit): deposit is CashDeposit => deposit !== null),
  };
}
