import type { Membership } from "../../queries/subscription.types";

// POST-MAPPER fixtures, imported by STORIES (and this feature's own tests) ONLY — see
// catalog/live's own fixtures files for the convention this follows.

/**
 * An ordinary active member, well inside their term.
 *
 * The time-of-day is deliberately mid-morning UTC (not midnight) so it lands on the SAME calendar
 * date in IST as in UTC — `MembershipCard`'s formatter pins `Asia/Kolkata`, and a midnight-UTC
 * instant would print one day ahead in IST, which is not what this fixture is testing.
 */
export const activeMembership: Membership = {
  planName: "Landlord Partner",
  discountBps: 2000,
  validUntil: new Date("2027-03-31T10:00:00.000Z"),
};

/**
 * A subscription whose `validUntil` is already in the past.
 *
 * The REAL backend never actually returns this shape — `GET /me/subscription` answers a lapsed
 * grant the exact same way it answers "never had one" (`internal/subscription.Service
 * .MySubscription`'s `ActiveAt` check) — but `MembershipCard` must not derive that itself by
 * comparing dates, so this fixture exists to prove it doesn't: a past date renders exactly like a
 * current one, with no warning, no "expired" label, no different styling. See
 * `MembershipCard.test.tsx` and `account/CLAUDE.md`.
 */
export const lapsedMembership: Membership = {
  planName: "Hostel Partner",
  discountBps: 1000,
  validUntil: new Date("2026-01-31T10:00:00.000Z"),
};

/** A plan name long enough to prove it truncates rather than widening the card. */
export const longPlanNameMembership: Membership = {
  planName: "Landlord Partner — Whitefield Portfolio Extended Renewal",
  discountBps: 1500,
  validUntil: new Date("2027-01-31T10:00:00.000Z"),
};
