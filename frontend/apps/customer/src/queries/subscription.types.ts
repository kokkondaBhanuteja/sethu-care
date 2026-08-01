// Post-mapper shape for the customer's own subscription read (GET /me/subscription).
//
// Deliberately NOT a union of "member"/"non-member"/"lapsed" — the backend already collapses
// "never had one", "revoked" and "lapsed by IST date" into the SAME well-defined empty answer
// (`internal/subscription.Service.MySubscription`), and this type mirrors that: `Membership | null`,
// nothing else. See `useSubscription.ts` for why the frontend adds two more cases (loading, a failed
// read) to that same `null`, rather than modelling them separately.

export interface Membership {
  planName: string;
  /** Basis points; 1000 = 10%. Never used for money arithmetic here except through
   *  `@sethu/domain`'s `applyDiscountBps` — see `features/booking/ConfirmScreen.tsx`. */
  discountBps: number;
  validUntil: Date;
}
