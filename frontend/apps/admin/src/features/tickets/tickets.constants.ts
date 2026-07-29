import {
  SLA_STATES,
  TICKET_CATEGORIES,
  TICKET_PRIORITIES,
  TICKET_SEGMENTS,
  type SlaState,
  type TicketCategory,
  type TicketPriority,
  type TicketSegment,
} from "./tickets.types";

export const TICKET_QUERY_KEYS = {
  list: (segment: TicketSegment, category: string) =>
    ["tickets", "list", segment, category] as const,
  detail: (ticketId: string) => ["tickets", "detail", ticketId] as const,
};

export const SEGMENT_LABEL_KEYS: Record<TicketSegment, string> = {
  [TICKET_SEGMENTS.open]: "segments.open",
  [TICKET_SEGMENTS.pending]: "segments.pending",
  [TICKET_SEGMENTS.resolved]: "segments.resolved",
};

/** Every category the queue can hold, in filter order — the "All" chip is added by the filter bar. */
export const CATEGORY_ORDER: readonly TicketCategory[] = [
  TICKET_CATEGORIES.safety,
  TICKET_CATEGORIES.serviceQuality,
  TICKET_CATEGORIES.providerBehaviour,
  TICKET_CATEGORIES.billing,
  TICKET_CATEGORIES.bookingIssue,
  TICKET_CATEGORIES.technical,
  TICKET_CATEGORIES.other,
];

export const CATEGORY_LABEL_KEYS: Record<TicketCategory, string> = {
  [TICKET_CATEGORIES.safety]: "categories.safety",
  [TICKET_CATEGORIES.serviceQuality]: "categories.serviceQuality",
  [TICKET_CATEGORIES.providerBehaviour]: "categories.providerBehaviour",
  [TICKET_CATEGORIES.billing]: "categories.billing",
  [TICKET_CATEGORIES.bookingIssue]: "categories.bookingIssue",
  [TICKET_CATEGORIES.technical]: "categories.technical",
  [TICKET_CATEGORIES.other]: "categories.other",
};

type PillTone = "danger" | "warning" | "success" | "neutral" | "brand" | "info";

/** Safety is the only category that carries a colour of its own (danger); the rest read neutral, so
 *  colour stays reserved for the signal that must never be missed (§6.25). */
export const CATEGORY_TONE: Record<TicketCategory, PillTone> = {
  [TICKET_CATEGORIES.safety]: "danger",
  [TICKET_CATEGORIES.serviceQuality]: "neutral",
  [TICKET_CATEGORIES.providerBehaviour]: "neutral",
  [TICKET_CATEGORIES.billing]: "neutral",
  [TICKET_CATEGORIES.bookingIssue]: "neutral",
  [TICKET_CATEGORIES.technical]: "neutral",
  [TICKET_CATEGORIES.other]: "neutral",
};

export const PRIORITY_LABEL_KEYS: Record<TicketPriority, string> = {
  [TICKET_PRIORITIES.urgent]: "priorities.urgent",
  [TICKET_PRIORITIES.high]: "priorities.high",
  [TICKET_PRIORITIES.normal]: "priorities.normal",
  [TICKET_PRIORITIES.low]: "priorities.low",
};

export const PRIORITY_TONE: Record<TicketPriority, PillTone> = {
  [TICKET_PRIORITIES.urgent]: "danger",
  [TICKET_PRIORITIES.high]: "warning",
  [TICKET_PRIORITIES.normal]: "neutral",
  [TICKET_PRIORITIES.low]: "neutral",
};

/** SLA dot: token colour + caption key. Colour never stands alone (§4.8) — the word ships with it. */
export const SLA_PRESENTATION: Record<
  SlaState,
  { readonly dotClassName: string; readonly labelKey: string }
> = {
  [SLA_STATES.ok]: { dotClassName: "bg-success-fg", labelKey: "sla.ok" },
  [SLA_STATES.approaching]: { dotClassName: "bg-warning-fg", labelKey: "sla.approaching" },
  [SLA_STATES.breached]: { dotClassName: "bg-danger-fg", labelKey: "sla.breached" },
};

/** Editable canned replies (§6.26) — a short chip label inserts the full template into the composer,
 *  which is then changed before sending. */
export const CANNED_RESPONSES: readonly {
  readonly id: string;
  readonly labelKey: string;
  readonly textKey: string;
}[] = [
  { id: "apology", labelKey: "canned.apologyLabel", textKey: "canned.apology" },
  { id: "refund_started", labelKey: "canned.refundStartedLabel", textKey: "canned.refundStarted" },
  { id: "reassigned", labelKey: "canned.reassignedLabel", textKey: "canned.reassigned" },
  { id: "need_info", labelKey: "canned.needInfoLabel", textKey: "canned.needInfo" },
  { id: "closing", labelKey: "canned.closingLabel", textKey: "canned.closing" },
];
