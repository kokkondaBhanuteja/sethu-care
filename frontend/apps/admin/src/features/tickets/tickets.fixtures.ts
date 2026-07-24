import {
  MESSAGE_AUTHORS,
  RESOLUTION_REASONS,
  SLA_STATES,
  TICKET_CATEGORIES,
  TICKET_PRIORITIES,
  TICKET_SEGMENTS,
  type Ticket,
  type TicketDetail,
} from "./tickets.types";

// Deterministic mock tickets until `/ops/tickets*` lands. Each is a full detail (thread included);
// the queue rows are DERIVED (`toListRow`), so a row and its detail can never disagree.

const A = MESSAGE_AUTHORS;

const DETAILS: readonly TicketDetail[] = [
  {
    id: "TKT-260",
    reference: "#T-260",
    customerName: "Anita Sharma",
    customerId: "CUST-4460",
    subject: "Technician was aggressive at the door",
    category: TICKET_CATEGORIES.safety,
    priority: TICKET_PRIORITIES.urgent,
    status: TICKET_SEGMENTS.open,
    linkedBookingRef: "#B-8817",
    linkedBookingId: "BK-8817",
    createdAt: "2026-07-20T15:10:00.000Z",
    slaState: SLA_STATES.breached,
    lastMessagePreview: "I felt unsafe and asked him to leave.",
    lastMessageAuthor: A.customer,
    resolutionReason: null,
    messages: [
      { id: "m1", author: A.customer, authorName: "Anita Sharma", text: "The technician for #B-8817 was aggressive when I asked him to wear shoe covers.", createdAt: "2026-07-20T15:05:00.000Z", internal: false },
      { id: "m2", author: A.system, authorName: "System", text: "Priority raised to Urgent — safety category.", createdAt: "2026-07-20T15:06:00.000Z", internal: false },
      { id: "m3", author: A.customer, authorName: "Anita Sharma", text: "I felt unsafe and asked him to leave.", createdAt: "2026-07-20T15:10:00.000Z", internal: false },
    ],
  },
  {
    id: "TKT-244",
    reference: "#T-244",
    customerName: "Meena Reddy",
    customerId: "CUST-4390",
    subject: "Charged a cancellation fee unfairly",
    category: TICKET_CATEGORIES.billing,
    priority: TICKET_PRIORITIES.high,
    status: TICKET_SEGMENTS.open,
    linkedBookingRef: "#B-8809",
    linkedBookingId: "BK-8809",
    createdAt: "2026-07-20T11:30:00.000Z",
    slaState: SLA_STATES.approaching,
    lastMessagePreview: "The provider never arrived, why the fee?",
    lastMessageAuthor: A.customer,
    resolutionReason: null,
    messages: [
      { id: "m1", author: A.customer, authorName: "Meena Reddy", text: "I was charged a cancellation fee on #B-8809 but the provider never arrived.", createdAt: "2026-07-20T11:20:00.000Z", internal: false },
      { id: "m2", author: A.admin, authorName: "Priya Sharma", text: "Sorry about that, Meena — let me check the booking timeline.", createdAt: "2026-07-20T11:25:00.000Z", internal: false },
      { id: "m3", author: A.customer, authorName: "Meena Reddy", text: "The provider never arrived, why the fee?", createdAt: "2026-07-20T11:30:00.000Z", internal: false },
    ],
  },
  {
    id: "TKT-250",
    reference: "#T-250",
    customerName: "Vikram Rao",
    customerId: null,
    subject: "Wrong service delivered",
    category: TICKET_CATEGORIES.serviceQuality,
    priority: TICKET_PRIORITIES.high,
    status: TICKET_SEGMENTS.open,
    linkedBookingRef: "#B-8820",
    linkedBookingId: "BK-8820",
    createdAt: "2026-07-20T09:00:00.000Z",
    slaState: SLA_STATES.approaching,
    lastMessagePreview: "I booked AC repair but got a cleaning.",
    lastMessageAuthor: A.customer,
    resolutionReason: null,
    messages: [
      { id: "m1", author: A.customer, authorName: "Vikram Rao", text: "I booked AC repair but got a cleaning.", createdAt: "2026-07-20T09:00:00.000Z", internal: false },
    ],
  },
  {
    id: "TKT-255",
    reference: "#T-255",
    customerName: "Karthik Iyer",
    customerId: null,
    subject: "App crashes on the payment screen",
    category: TICKET_CATEGORIES.technical,
    priority: TICKET_PRIORITIES.normal,
    status: TICKET_SEGMENTS.open,
    linkedBookingRef: null,
    linkedBookingId: null,
    createdAt: "2026-07-20T08:00:00.000Z",
    slaState: SLA_STATES.ok,
    lastMessagePreview: "It freezes right after I tap Pay.",
    lastMessageAuthor: A.customer,
    resolutionReason: null,
    messages: [
      { id: "m1", author: A.customer, authorName: "Karthik Iyer", text: "The app freezes right after I tap Pay.", createdAt: "2026-07-20T08:00:00.000Z", internal: false },
    ],
  },
  {
    id: "TKT-233",
    reference: "#T-233",
    customerName: "Priya Nair",
    customerId: "CUST-4288",
    subject: "Payment failed twice but money debited",
    category: TICKET_CATEGORIES.billing,
    priority: TICKET_PRIORITIES.high,
    status: TICKET_SEGMENTS.pending,
    linkedBookingRef: "#B-8790",
    linkedBookingId: "BK-8790",
    createdAt: "2026-07-19T10:00:00.000Z",
    slaState: SLA_STATES.ok,
    lastMessagePreview: "Please share the bank reference number.",
    lastMessageAuthor: A.admin,
    resolutionReason: null,
    messages: [
      { id: "m1", author: A.customer, authorName: "Priya Nair", text: "Payment failed twice on #B-8790 but the money was debited.", createdAt: "2026-07-19T09:30:00.000Z", internal: false },
      { id: "m2", author: A.admin, authorName: "Ravi Kumar", text: "Please share the bank reference number.", createdAt: "2026-07-19T10:00:00.000Z", internal: false },
    ],
  },
  {
    id: "TKT-201",
    reference: "#T-201",
    customerName: "Ravi Kumar",
    customerId: "CUST-4471",
    subject: "Refund not received",
    category: TICKET_CATEGORIES.billing,
    priority: TICKET_PRIORITIES.normal,
    status: TICKET_SEGMENTS.resolved,
    linkedBookingRef: "#B-8590",
    linkedBookingId: "BK-8590",
    createdAt: "2026-07-05T09:00:00.000Z",
    slaState: SLA_STATES.ok,
    lastMessagePreview: "Refund completed to the original method.",
    lastMessageAuthor: A.admin,
    resolutionReason: RESOLUTION_REASONS.refunded,
    messages: [
      { id: "m1", author: A.customer, authorName: "Ravi Kumar", text: "I still haven't received the refund for #B-8590.", createdAt: "2026-07-05T09:00:00.000Z", internal: false },
      { id: "m2", author: A.admin, authorName: "Priya Sharma", text: "Refund completed to the original method.", createdAt: "2026-07-06T09:00:00.000Z", internal: false },
      { id: "m3", author: A.system, authorName: "System", text: "Ticket resolved — refunded.", createdAt: "2026-07-06T09:01:00.000Z", internal: false },
    ],
  },
];

export const TICKET_DETAILS: Record<string, TicketDetail> = Object.fromEntries(
  DETAILS.map((detail) => [detail.id, detail]),
);

/** A queue row is the ticket minus its thread and resolution (§6.25). */
export function toListRow(detail: TicketDetail): Ticket {
  const { messages: _messages, resolutionReason: _reason, ...row } = detail;
  return row;
}

export const TICKETS: readonly Ticket[] = DETAILS.map(toListRow);
