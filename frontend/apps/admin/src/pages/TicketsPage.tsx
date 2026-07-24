import { useIsDesktop } from "../hooks/useBreakpoint";
import { TicketListDesktop } from "../features/tickets/TicketList.desktop";
import { TicketListMobile } from "../features/tickets/TicketList.mobile";

/** `/tickets` — Support Tickets (spec §6.25). Work the support queue: Open / Pending / Resolved,
 *  safety first, then SLA and priority. Two shells over one `useTicketList` hook. */
export default function TicketsPage() {
  return useIsDesktop() ? <TicketListDesktop /> : <TicketListMobile />;
}
