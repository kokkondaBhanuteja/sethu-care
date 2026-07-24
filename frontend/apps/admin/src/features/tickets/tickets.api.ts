import {
  fetchTicketCountsMock,
  fetchTicketDetailMock,
  fetchTicketsMock,
  reopenTicketMock,
  replyMock,
  resolveTicketMock,
} from "./tickets.mock";
import type {
  ReplyInput,
  ResolveInput,
  Ticket,
  TicketDetail,
  TicketSegment,
} from "./tickets.types";

// The one boundary between the Tickets screens and their data.
//
// `/ops/tickets` (list, detail, reply) is on the backend's list (docs/admin-api-contract.md,
// "MISSING — v1.1"), so every call reads/writes the mock today. When the endpoints land, add the
// `env.useMocks` guard + generated-client calls + pure mappers here; nothing above this file moves.

export async function fetchTickets(
  segment: TicketSegment,
  category: string,
  signal?: AbortSignal,
): Promise<readonly Ticket[]> {
  return fetchTicketsMock(segment, category, signal);
}

export async function fetchTicketCounts(): Promise<Record<TicketSegment, number>> {
  return fetchTicketCountsMock();
}

export async function fetchTicketDetail(
  ticketId: string,
  signal?: AbortSignal,
): Promise<TicketDetail> {
  return fetchTicketDetailMock(ticketId, signal);
}

export async function replyToTicket(input: ReplyInput, authorName: string): Promise<TicketDetail> {
  return replyMock(input, authorName);
}

export async function resolveTicket(
  input: ResolveInput,
  systemText: string,
): Promise<TicketDetail> {
  return resolveTicketMock(input, systemText);
}

export async function reopenTicket(ticketId: string, systemText: string): Promise<TicketDetail> {
  return reopenTicketMock(ticketId, systemText);
}
