import { useTranslation } from "@sethu/i18n";

import { ComingSoonState } from "../components/ui/states/ComingSoonState";
import { useIsDesktop } from "../hooks/useBreakpoint";
import { TICKETS_BACKED } from "../lib/env";
import { TicketListDesktop } from "../features/tickets/TicketList.desktop";
import { TicketListMobile } from "../features/tickets/TicketList.mobile";
import { PageFrame } from "../layouts/PageFrame";
import { ROUTES } from "../routes/routes.constants";

/** `/tickets` — Support Tickets (spec §6.25). Work the support queue: Open / Pending / Resolved,
 *  safety first, then SLA and priority. Two shells over one `useTicketList` hook.
 *
 *  Gated on `TICKETS_BACKED` — an invented queue is worse than no queue, because an operator
 *  who works it believes real customers have been answered. */
export default function TicketsPage() {
  const { t } = useTranslation("adminShell");
  const isDesktop = useIsDesktop();

  if (!TICKETS_BACKED) {
    return (
      <PageFrame title={t("nav.tickets")}>
        <ComingSoonState
          section={t("nav.tickets")}
          interim={{
            hint: t("state.ticketsHint"),
            linkLabel: t("state.ticketsHintAction"),
            to: ROUTES.alerts,
          }}
        />
      </PageFrame>
    );
  }

  return isDesktop ? <TicketListDesktop /> : <TicketListMobile />;
}
