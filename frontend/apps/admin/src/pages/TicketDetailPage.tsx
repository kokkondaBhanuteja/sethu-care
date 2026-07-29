import { useParams } from "react-router";
import { useTranslation } from "@sethu/i18n";

import { ComingSoonState } from "../components/ui/states/ComingSoonState";
import { useIsDesktop } from "../hooks/useBreakpoint";
import { TICKETS_BACKED } from "../lib/env";
import { TicketDetailDesktop } from "../features/tickets/TicketDetail.desktop";
import { TicketDetailMobile } from "../features/tickets/TicketDetail.mobile";
import { PageFrame } from "../layouts/PageFrame";
import { ROUTES } from "../routes/routes.constants";

/** `/tickets/:ticketId` — Ticket Detail (spec §6.26). Read the conversation, resolve the problem.
 *
 *  Gated on `TICKETS_BACKED`: Reply would otherwise append to an in-memory thread and report
 *  the customer answered. */
export default function TicketDetailPage() {
  const { ticketId = "" } = useParams();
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

  return isDesktop ? (
    <TicketDetailDesktop ticketId={ticketId} />
  ) : (
    <TicketDetailMobile ticketId={ticketId} />
  );
}
