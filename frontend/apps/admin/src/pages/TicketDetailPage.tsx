import { useParams } from "react-router";

import { useIsDesktop } from "../hooks/useBreakpoint";
import { TicketDetailDesktop } from "../features/tickets/TicketDetail.desktop";
import { TicketDetailMobile } from "../features/tickets/TicketDetail.mobile";

/** `/tickets/:ticketId` — Ticket Detail (spec §6.26). Read the conversation, resolve the problem. */
export default function TicketDetailPage() {
  const { ticketId = "" } = useParams();
  return useIsDesktop() ? (
    <TicketDetailDesktop ticketId={ticketId} />
  ) : (
    <TicketDetailMobile ticketId={ticketId} />
  );
}
