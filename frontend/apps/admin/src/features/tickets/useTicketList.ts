import { useState } from "react";
import { useQuery, type UseQueryResult } from "@tanstack/react-query";

import { fetchTicketCounts, fetchTickets } from "./tickets.api";
import { TICKET_QUERY_KEYS } from "./tickets.constants";
import { TICKET_SEGMENTS, type Ticket, type TicketSegment } from "./tickets.types";

/** The "All categories" sentinel — a view, not a server value. */
export const CATEGORY_ALL = "all";

export interface UseTicketListResult {
  readonly segment: TicketSegment;
  setSegment: (segment: TicketSegment) => void;
  readonly category: string;
  setCategory: (category: string) => void;
  readonly query: UseQueryResult<readonly Ticket[]>;
  readonly counts: Record<TicketSegment, number> | undefined;
}

/**
 * The §6.25 queue over one hook: the segment (Open / Pending / Resolved) and the category filter,
 * both keyed into the query so switching either is a cache hit. The server sorts (safety first,
 * then SLA, then priority); the mock reproduces it so the two behave alike.
 */
export function useTicketList(): UseTicketListResult {
  const [segment, setSegment] = useState<TicketSegment>(TICKET_SEGMENTS.open);
  const [category, setCategory] = useState<string>(CATEGORY_ALL);

  const query = useQuery({
    queryKey: TICKET_QUERY_KEYS.list(segment, category),
    queryFn: ({ signal }) => fetchTickets(segment, category, signal),
  });

  const countsQuery = useQuery({
    queryKey: ["tickets", "counts"],
    queryFn: () => fetchTicketCounts(),
  });

  return { segment, setSegment, category, setCategory, query, counts: countsQuery.data };
}
