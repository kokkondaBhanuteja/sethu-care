import { mockRead, mockWrite } from "../../mocks/mockTransport";
import { TICKET_DETAILS, toListRow } from "./tickets.fixtures";
import {
  MESSAGE_AUTHORS,
  SLA_STATES,
  TICKET_CATEGORIES,
  TICKET_PRIORITIES,
  TICKET_SEGMENTS,
  type ReplyInput,
  type ResolveInput,
  type Ticket,
  type TicketDetail,
  type TicketMessage,
  type TicketSegment,
} from "./tickets.types";

const store: Record<string, TicketDetail> = JSON.parse(JSON.stringify(TICKET_DETAILS));
const STAMP = "2026-07-20T10:12:00.000Z";

const SLA_RANK: Record<string, number> = {
  [SLA_STATES.breached]: 0,
  [SLA_STATES.approaching]: 1,
  [SLA_STATES.ok]: 2,
};
const PRIORITY_RANK: Record<string, number> = {
  [TICKET_PRIORITIES.urgent]: 0,
  [TICKET_PRIORITIES.high]: 1,
  [TICKET_PRIORITIES.normal]: 2,
  [TICKET_PRIORITIES.low]: 3,
};

/** Safety first, then SLA urgency, then priority, then oldest — the §6.25 sort (never chronological). */
function compareTickets(first: Ticket, second: Ticket): number {
  const safety =
    Number(second.category === TICKET_CATEGORIES.safety) -
    Number(first.category === TICKET_CATEGORIES.safety);
  if (safety !== 0) return safety;
  if (SLA_RANK[first.slaState] !== SLA_RANK[second.slaState]) {
    return (SLA_RANK[first.slaState] ?? 9) - (SLA_RANK[second.slaState] ?? 9);
  }
  if (PRIORITY_RANK[first.priority] !== PRIORITY_RANK[second.priority]) {
    return (PRIORITY_RANK[first.priority] ?? 9) - (PRIORITY_RANK[second.priority] ?? 9);
  }
  return first.createdAt.localeCompare(second.createdAt);
}

export async function fetchTicketsMock(
  segment: TicketSegment,
  category: string,
  signal?: AbortSignal,
): Promise<readonly Ticket[]> {
  return mockRead(
    () =>
      Object.values(store)
        .filter((ticket) => ticket.status === segment)
        .filter((ticket) => category === "all" || ticket.category === category)
        .map(toListRow)
        .sort(compareTickets),
    { ...(signal ? { signal } : {}), emptyValue: [] },
  );
}

/** The count for each segment, so the Open / Pending / Resolved switch can label every tab. */
export async function fetchTicketCountsMock(): Promise<Record<TicketSegment, number>> {
  return mockRead(() => {
    const counts = {
      [TICKET_SEGMENTS.open]: 0,
      [TICKET_SEGMENTS.pending]: 0,
      [TICKET_SEGMENTS.resolved]: 0,
    };
    for (const ticket of Object.values(store)) counts[ticket.status] += 1;
    return counts;
  }, {});
}

export async function fetchTicketDetailMock(
  ticketId: string,
  signal?: AbortSignal,
): Promise<TicketDetail> {
  return mockRead(
    () => {
      const ticket = store[ticketId];
      if (!ticket) throw new Error(`Unknown ticket ${ticketId}`);
      return ticket;
    },
    { ...(signal ? { signal } : {}) },
  );
}

function appendMessage(ticket: TicketDetail, message: TicketMessage): TicketDetail {
  return {
    ...ticket,
    messages: [...ticket.messages, message],
    // Internal notes are admin-only, so they never become the customer-facing last-message preview.
    lastMessagePreview: message.internal ? ticket.lastMessagePreview : message.text,
    lastMessageAuthor: message.internal ? ticket.lastMessageAuthor : message.author,
  };
}

export async function replyMock(input: ReplyInput, authorName: string): Promise<TicketDetail> {
  return mockWrite(() => {
    const ticket = store[input.ticketId];
    if (!ticket) throw new Error(`Unknown ticket ${input.ticketId}`);
    const message: TicketMessage = {
      id: `m${ticket.messages.length + 1}`,
      author: MESSAGE_AUTHORS.admin,
      authorName,
      text: input.text,
      createdAt: STAMP,
      internal: input.internal,
    };
    const updated = appendMessage(ticket, message);
    store[input.ticketId] = updated;
    return updated;
  });
}

export async function resolveTicketMock(
  input: ResolveInput,
  systemText: string,
): Promise<TicketDetail> {
  return mockWrite(() => {
    const ticket = store[input.ticketId];
    if (!ticket) throw new Error(`Unknown ticket ${input.ticketId}`);
    const event: TicketMessage = {
      id: `m${ticket.messages.length + 1}`,
      author: MESSAGE_AUTHORS.system,
      authorName: "System",
      text: systemText,
      createdAt: STAMP,
      internal: false,
    };
    const updated: TicketDetail = {
      ...appendMessage(ticket, event),
      status: TICKET_SEGMENTS.resolved,
      resolutionReason: input.reasonCode,
    };
    store[input.ticketId] = updated;
    return updated;
  });
}

export async function reopenTicketMock(
  ticketId: string,
  systemText: string,
): Promise<TicketDetail> {
  return mockWrite(() => {
    const ticket = store[ticketId];
    if (!ticket) throw new Error(`Unknown ticket ${ticketId}`);
    const event: TicketMessage = {
      id: `m${ticket.messages.length + 1}`,
      author: MESSAGE_AUTHORS.system,
      authorName: "System",
      text: systemText,
      createdAt: STAMP,
      internal: false,
    };
    const updated: TicketDetail = {
      ...appendMessage(ticket, event),
      status: TICKET_SEGMENTS.open,
      resolutionReason: null,
    };
    store[ticketId] = updated;
    return updated;
  });
}
