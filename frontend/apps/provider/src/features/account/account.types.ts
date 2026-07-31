// The shape the ACCOUNT SCREEN works in — post-mapper, every field required except the one that is
// allowed to be genuinely absent (a deposit's receiver).
//
// Mirrors today.types.ts's reasoning: huma runs with FieldsOptionalByDefault, so every field on the
// generated MyCashOutputBody/CashDepositResponse is optional. The mapper (account.api.map.ts)
// narrows once, at the boundary, rather than making CashCard/ClearingLog each decide what a missing
// field means.
//
// The technician's admin standing (`ACTIVE`/`SUSPENDED`/`BLOCKED`) is NOT declared here any more —
// it moved to `../../lib/technicianStanding.ts`'s `TechnicianStanding`, shared with
// `features/availability/availability.api.ts`. See that file's own comment for why (both features
// need the exact same union, and duplicating it here rather than promoting it was the wrong call).

/**
 * One entry in the clearing log — a deposit already handed to an admin.
 *
 * `receivedByName` is deliberately nullable even after mapping: it is null both when the backend
 * sent no name at all AND when the backend's `received_by_name` was blank because the deposit was
 * a SELF-deposit (the technician handing cash to themselves — suppressed server-side, by id, in
 * `ListTechnicianDeposits`; see `resolveReceiverName` in account.api.map.ts for why the client does
 * not re-check this). The log does not distinguish the two cases in its rendering, because neither
 * is useful to show as "received by" — either nobody else is on record, or the record is the
 * technician themselves, which answers a question ("who has my money now") the technician did not
 * ask.
 */
export interface CashDeposit {
  bookingId: string;
  amountLabel: string;
  /** Already formatted for display (e.g. "31 Jul 2026") — see account.api.map.ts's formatter. */
  depositedAt: string;
  receivedByName: string | null;
}

/**
 * GET /me/cash, narrowed to what the screen renders. Every money field is a formatted display
 * STRING (via @sethu/domain's formatRupeeString) — never the send-format string the wire itself
 * uses (see account.api.map.ts's comment on the bug this avoids).
 */
export interface CashPosition {
  outstandingLabel: string;
  collectedLabel: string;
  depositedLabel: string;
  /** Excludes anything the mapper could not attribute to a real handover — see toCashDeposit. */
  deposits: CashDeposit[];
}
