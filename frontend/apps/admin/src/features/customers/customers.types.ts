// Shapes for Customer Lookup (spec §6.23) and Customer Profile (spec §6.24), mapped from the REAL
// `/ops/customers*` payloads in `customers.api.map.ts`.
//
// Privacy is a type-level concern here: the list carries a MASKED phone only (§6.23) — masked by the
// server, at the source — while the full number lives on the profile and is revealed on demand
// (§6.24). No shape here can hold a payment instrument at all.

/**
 * The flags that change how a support conversation should go, DERIVED by the server on every read
 * (a stored flag goes stale the moment the next booking lands). The list shows the loudest; the
 * profile shows them all.
 *
 * The spec also names `multiple_complaints` and `payment_failures`. Neither is here, because
 * nothing stores either fact — and an operator reads a missing flag as "no problem", so a flag the
 * data cannot support is worse than its absence.
 */
export const CUSTOMER_FLAGS = {
  blocked: "blocked",
  vip: "vip",
  highCancellation: "high_cancellation",
  repeatedRefunds: "repeated_refunds",
} as const;

export type CustomerFlag = (typeof CUSTOMER_FLAGS)[keyof typeof CUSTOMER_FLAGS];

/** Standing account state. Blocked prevents NEW bookings; it never touches active ones (§6.24). */
export const CUSTOMER_STATUSES = {
  active: "active",
  blocked: "blocked",
} as const;

export type CustomerStatus = (typeof CUSTOMER_STATUSES)[keyof typeof CUSTOMER_STATUSES];

/** How a lookup query was recognised — drives the `customer_search` analytics and the result hint.
 *  The server matches name and phone; the other two are how the console CLASSIFIES what was typed,
 *  not a promise about what it will search. */
export const LOOKUP_QUERY_KINDS = {
  phone: "phone",
  name: "name",
  booking: "booking",
} as const;

export type LookupQueryKind = (typeof LOOKUP_QUERY_KINDS)[keyof typeof LOOKUP_QUERY_KINDS];

/** A search result row (§6.23) — masked phone only, the three loud flags, the money as paise. */
export interface CustomerSummary {
  readonly id: string;
  readonly name: string;
  /** "+91 •••••43210" — the full number is never in the list. */
  readonly maskedPhone: string;
  readonly totalBookings: number;
  readonly lifetimeValuePaise: number;
  readonly joinedAt: string;
  readonly status: CustomerStatus;
  readonly flags: readonly CustomerFlag[];
}

/** The lifetime stats block (§6.24). Every figure is computed server-side, including the rate. */
export interface CustomerStats {
  readonly totalBookings: number;
  readonly completedBookings: number;
  readonly cancelledBookings: number;
  /** 0..1. */
  readonly cancellationRate: number;
  readonly lifetimeValuePaise: number;
  /** Credit issued back to this customer — refunds and apologies. */
  readonly refundsPaise: number;
  /** 0..5, the mean rating this customer GAVE providers. */
  readonly avgRatingGiven: number;
}

export interface SavedAddress {
  readonly id: string;
  readonly label: string;
  readonly line: string;
  readonly area: string;
}

/** A booking-history row (§6.24) — enough to scan and open, not the full booking. */
export interface CustomerBooking {
  readonly id: string;
  readonly reference: string;
  readonly service: string;
  readonly state: string;
  /** Absent on a booking with no scheduled slot yet. */
  readonly slotAt?: string;
  readonly amountPaise: number;
}

/**
 * The full profile (§6.24). Phone is the real number — the header reveals it on demand.
 *
 * This is exactly what `/ops/customers/{id}` serves. The artifact also draws a wallet balance,
 * internal notes, saved payment instruments and linked tickets; none of the four has a store behind
 * it, so no field here can hold one. A shape that cannot carry invented data is the cheapest place
 * to enforce that the screen never shows any.
 */
export interface CustomerProfile {
  readonly id: string;
  readonly name: string;
  readonly phone: string;
  readonly joinedAt: string;
  readonly status: CustomerStatus;
  /** Set only while `status` is blocked — the code the operator picked. */
  readonly blockedReasonCode?: string;
  readonly flags: readonly CustomerFlag[];
  readonly stats: CustomerStats;
  readonly addresses: readonly SavedAddress[];
  readonly recentBookings: readonly CustomerBooking[];
  /** The optimistic-concurrency token the block echoes back; 0 for a customer never acted on. */
  readonly version: number;
}

/** Input for the one step-up mutation this screen offers (§6.24). */
export interface BlockCustomerInput {
  readonly customerId: string;
  readonly reasonCode: string;
  readonly note: string;
  readonly version: number;
}
