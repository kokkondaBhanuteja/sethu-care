// Shapes for Support Tickets (spec §6.25) and Ticket Detail (spec §6.26). Normative until the
// `/ops/tickets*` endpoints in docs/admin-api-contract.md ("MISSING — v1.1") land.

/** The queue segments (§6.25). Pending means "awaiting the customer", not "awaiting us". */
export const TICKET_SEGMENTS = {
  open: "open",
  pending: "pending",
  resolved: "resolved",
} as const;

export type TicketSegment = (typeof TICKET_SEGMENTS)[keyof typeof TICKET_SEGMENTS];

/** Categories (§6.25). Safety concerns always sort to the top and are drawn distinct. */
export const TICKET_CATEGORIES = {
  serviceQuality: "service_quality",
  providerBehaviour: "provider_behaviour",
  billing: "billing",
  bookingIssue: "booking_issue",
  technical: "technical",
  safety: "safety",
  other: "other",
} as const;

export type TicketCategory = (typeof TICKET_CATEGORIES)[keyof typeof TICKET_CATEGORIES];

export const TICKET_PRIORITIES = {
  urgent: "urgent",
  high: "high",
  normal: "normal",
  low: "low",
} as const;

export type TicketPriority = (typeof TICKET_PRIORITIES)[keyof typeof TICKET_PRIORITIES];

/** SLA health (§6.25): first response 2h, resolution 24h — amber approaching, red breached. */
export const SLA_STATES = {
  ok: "ok",
  approaching: "approaching",
  breached: "breached",
} as const;

export type SlaState = (typeof SLA_STATES)[keyof typeof SLA_STATES];

/** Who sent a message — customer (left), admin (right), or a system event (centred). */
export const MESSAGE_AUTHORS = {
  customer: "customer",
  admin: "admin",
  system: "system",
} as const;

export type MessageAuthor = (typeof MESSAGE_AUTHORS)[keyof typeof MESSAGE_AUTHORS];

/** Reason codes for resolving a ticket (§6.26 — resolution requires one). */
export const RESOLUTION_REASONS = {
  resolved: "resolved",
  duplicate: "duplicate",
  noResponse: "no_response",
  notAnIssue: "not_an_issue",
  refunded: "refunded",
} as const;

export type ResolutionReason = (typeof RESOLUTION_REASONS)[keyof typeof RESOLUTION_REASONS];

/** A queue row (§6.25). Age is derived from `createdAt`, never sent pre-formatted. */
export interface Ticket {
  readonly id: string;
  readonly reference: string;
  readonly customerName: string;
  readonly customerId: string | null;
  readonly subject: string;
  readonly category: TicketCategory;
  readonly priority: TicketPriority;
  readonly status: TicketSegment;
  readonly linkedBookingRef: string | null;
  readonly linkedBookingId: string | null;
  readonly createdAt: string;
  readonly slaState: SlaState;
  readonly lastMessagePreview: string;
  readonly lastMessageAuthor: MessageAuthor;
}

/** One message in the thread (§6.26). Internal notes are admin-only and drawn distinct. */
export interface TicketMessage {
  readonly id: string;
  readonly author: MessageAuthor;
  readonly authorName: string;
  readonly text: string;
  readonly createdAt: string;
  readonly internal: boolean;
}

/** The full ticket (§6.26) — the row plus the conversation and its links. */
export interface TicketDetail extends Ticket {
  readonly messages: readonly TicketMessage[];
  readonly resolutionReason: ResolutionReason | null;
}

export interface ReplyInput {
  readonly ticketId: string;
  readonly text: string;
  readonly internal: boolean;
}

export interface ResolveInput {
  readonly ticketId: string;
  readonly reasonCode: ResolutionReason;
}
