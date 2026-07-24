// Shapes for Customer Lookup (spec §6.23) and Customer Profile (spec §6.24). Normative until the
// `/ops/customers*` endpoints in docs/admin-api-contract.md ("MISSING — v1.1") land.
//
// Privacy is a type-level concern here: the list carries a MASKED phone only (§6.23); the full
// number lives on the profile and is revealed on demand (§6.24). Payment instruments are never more
// than a masked reference (§6.24) — there is no field on any shape that could hold a card number.

/**
 * The flags that change how a support conversation should go, surfaced automatically (§6.24). The
 * list shows the three loudest (blocked / high-cancellation / VIP); the profile shows them all.
 */
export const CUSTOMER_FLAGS = {
  blocked: "blocked",
  vip: "vip",
  highCancellation: "high_cancellation",
  repeatedRefunds: "repeated_refunds",
  multipleComplaints: "multiple_complaints",
  paymentFailures: "payment_failures",
} as const;

export type CustomerFlag = (typeof CUSTOMER_FLAGS)[keyof typeof CUSTOMER_FLAGS];

/** Standing account state. Blocked prevents NEW bookings; it never touches active ones (§6.24). */
export const CUSTOMER_STATUSES = {
  active: "active",
  blocked: "blocked",
} as const;

export type CustomerStatus = (typeof CUSTOMER_STATUSES)[keyof typeof CUSTOMER_STATUSES];

/** How a lookup query was recognised — drives the `customer_search` analytics and the result hint. */
export const LOOKUP_QUERY_KINDS = {
  phone: "phone",
  name: "name",
  email: "email",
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

/** The lifetime stats block (§6.24). */
export interface CustomerStats {
  readonly totalBookings: number;
  readonly completedBookings: number;
  readonly cancelledBookings: number;
  /** 0..1. */
  readonly cancellationRate: number;
  readonly lifetimeValuePaise: number;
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
  readonly slotAt: string;
  readonly amountPaise: number;
}

/** A linked support ticket, summarised for the profile's Tickets section. */
export interface CustomerTicketRef {
  readonly id: string;
  readonly reference: string;
  readonly subject: string;
  readonly status: string;
  readonly openedAt: string;
}

/** A payment instrument — a MASKED reference and nothing more (§6.24). */
export interface PaymentMethodRef {
  readonly id: string;
  /** e.g. "UPI · vikram@okhdfc", "Card •••• 4242". */
  readonly label: string;
  readonly isDefault: boolean;
}

/** An internal note left by an admin — visible to admins only. */
export interface CustomerNote {
  readonly id: string;
  readonly author: string;
  readonly text: string;
  readonly createdAt: string;
}

/** The full profile (§6.24). Phone is the real number — the header reveals it on demand. */
export interface CustomerProfile {
  readonly id: string;
  readonly name: string;
  readonly phone: string;
  readonly email: string;
  readonly joinedAt: string;
  readonly status: CustomerStatus;
  readonly flags: readonly CustomerFlag[];
  readonly stats: CustomerStats;
  readonly walletBalancePaise: number;
  readonly addresses: readonly SavedAddress[];
  readonly recentBookings: readonly CustomerBooking[];
  readonly tickets: readonly CustomerTicketRef[];
  readonly paymentMethods: readonly PaymentMethodRef[];
  readonly notes: readonly CustomerNote[];
}

/** Inputs for the two step-up mutations (§6.24). */
export interface GrantCreditInput {
  readonly customerId: string;
  readonly amountPaise: number;
  readonly reasonCode: string;
  readonly note: string;
}

export interface BlockCustomerInput {
  readonly customerId: string;
  readonly reasonCode: string;
  readonly note: string;
}
