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
 * Suppresses the receiver's name when it is the technician's OWN name.
 *
 * A self-deposit (a technician handing cash to an admin who logs it against that same technician)
 * sets the acting party to the technician, so the backend can honestly return the TECHNICIAN as the
 * receiver of their own deposit — nonsense in a log whose entire question is "who has my money now".
 * Showing a technician their own name as though someone else took custody would misreport their own
 * outstanding liability, not just look strange.
 *
 * Compared against the SESSION's own `name` (features/auth/session.store.ts), the one technician
 * identity this app still carries client-side — the technician id was deliberately removed (see
 * that store's file comment: "nothing anywhere reads it"). `pages/AccountPage.tsx` is what actually
 * reads the session and passes that name down to this feature; this function stays a plain,
 * dependency-free comparison so it is testable without a store or a component.
 *
 * `technicianName` is optional/nullable because a caller with no session name to compare against
 * (this function's own unit tests, most obviously) must get back the backend's name UNCHANGED, not
 * a name that is silently hidden for want of something to compare it to.
 *
 * A plain, trimmed equality check — not a fuzzy or case-insensitive one — is the honest comparison
 * here: both names ultimately come from the same source of truth (identity.Service), so a real
 * self-deposit matches exactly once whitespace is ignored, and loosening the comparison further
 * (case-folding, partial match) would risk hiding a real second party who happens to share a
 * similar-looking name, which is the one failure this suppression must never cause.
 */
export function resolveReceiverName(
  receivedByName: string | undefined,
  technicianName: string | null | undefined,
): string | null {
  if (!receivedByName) return null;
  if (technicianName && receivedByName.trim() === technicianName.trim()) return null;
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
function toCashDeposit(
  raw: CashDepositResponse,
  technicianName: string | null | undefined,
): CashDeposit | null {
  if (!raw.booking_id || !raw.deposited_at) return null;

  return {
    bookingId: raw.booking_id,
    amountLabel: formatRupeeString(raw.amount ?? "0"),
    depositedAt: formatDepositDate(raw.deposited_at),
    receivedByName: resolveReceiverName(raw.received_by_name, technicianName),
  };
}

/**
 * GET /me/cash, narrowed to what this screen renders.
 *
 * `technicianName` is optional and defaults to suppressing nothing — a caller with no name to
 * compare against (this function's own "maps a complete deposit" test, most obviously) gets back
 * exactly what the backend sent, unsuppressed. `pages/AccountPage.tsx` is the only real caller that
 * ever passes a name (read from the session store) — see resolveReceiverName's own comment.
 *
 * Absent money fields default to "0" rather than blank: a technician with nothing collected yet
 * should read "₹0.00", not a blank space that could be mistaken for a broken screen.
 */
export function toCashPosition(
  raw: MyCashOutputBody,
  technicianName?: string | null,
): CashPosition {
  return {
    outstandingLabel: formatRupeeString(raw.outstanding ?? "0"),
    collectedLabel: formatRupeeString(raw.collected ?? "0"),
    depositedLabel: formatRupeeString(raw.deposited ?? "0"),
    deposits: (raw.recent_deposits ?? [])
      .map((deposit) => toCashDeposit(deposit, technicianName))
      .filter((deposit): deposit is CashDeposit => deposit !== null),
  };
}
