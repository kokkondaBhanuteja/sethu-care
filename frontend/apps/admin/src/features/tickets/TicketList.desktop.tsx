import { useTranslation } from "@sethu/i18n";

import { PageMain } from "../../layouts/PageMain";
import { Topbar } from "../../layouts/Topbar";
import { TicketListBody } from "./TicketListBody";
import { useTicketList } from "./useTicketList";

/** §6.25 on the wider canvas: the segment switch, category filter and sorted queue over the
 *  PageShell rhythm. */
export function TicketListDesktop() {
  const { t } = useTranslation("adminTickets");
  const list = useTicketList();

  return (
    <>
      <Topbar title={t("title")} />
      <PageMain>
        <TicketListBody list={list} />
      </PageMain>
    </>
  );
}
