import { useTranslation } from "@sethu/i18n";

import { PageMain } from "../../layouts/PageMain";
import { Topbar } from "../../layouts/Topbar";
import { ROUTES } from "../../routes/routes.constants";
import { TicketDetailContent } from "./TicketDetailContent";

/** §6.26 on the wider canvas: a Tickets breadcrumb, then the conversation over the PageShell rhythm.
 *  The subject (in the header) is the page h1, so the Topbar renders no heading of its own. */
export function TicketDetailDesktop({ ticketId }: { ticketId: string }) {
  const { t } = useTranslation("adminTickets");

  return (
    <>
      <Topbar
        crumbs={[{ label: t("title"), to: ROUTES.tickets }, { label: t("detail.crumb") }]}
        pageRendersHeading
      />
      <PageMain>
        <TicketDetailContent ticketId={ticketId} />
      </PageMain>
    </>
  );
}
