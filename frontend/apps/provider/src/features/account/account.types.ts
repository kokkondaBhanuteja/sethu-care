// The shape the ACCOUNT SCREEN works in — post-mapper, every field required except the one that is
// allowed to be genuinely absent (a deposit's receiver).
//
// Mirrors today.types.ts's reasoning: huma runs with FieldsOptionalByDefault, so every field on the
// generated MyCashOutputBody/CashDepositResponse is optional. The mapper (account.api.map.ts)
// narrows once, at the boundary, rather than making CashCard/ClearingLog each decide what a missing
// field means.

/**
 * One entry in the clearing log — a deposit already handed to an admin.
 *
 * `receivedByName` is deliberately nullable even after mapping: it is null both when the backend
 * sent no name at all AND when the backend's name matched the signed-in technician's own name (a
 * self-deposit — see resolveReceiverName in account.api.map.ts). The log does not distinguish the
 * two cases in its rendering, because neither is useful to show as "received by" — either nobody
 * else is on record, or the record is the technician themselves, which answers a question ("who has
 * my money now") the technician did not ask.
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

/**
 * Mirrors features/availability/availability.api.ts's ProviderStanding exactly (itself GET
 * /me/profile's `standing` field). Duplicated rather than imported: importing a type from
 * features/availability would be this feature reaching into a sibling feature (ENGINEERING-STANDARDS
 * Part 1.3), which the account screen has no other reason to do — `pages/AccountPage.tsx` is the one
 * place `useAvailability`'s `standing` value and this feature actually meet, and TypeScript's
 * structural typing lets that value assign straight into this type with no cast. If a THIRD feature
 * ever needs this vocabulary, that is the point to promote it (to `@sethu/domain` or an app-shared
 * file) — not before (ENGINEERING-STANDARDS Part 3.2's "promote only when a real second consumer
 * appears", read together with Part 1.3's ban on cross-feature imports).
 */
export type AccountStanding = "ACTIVE" | "SUSPENDED" | "BLOCKED";
