import { useTranslation } from "@sethu/i18n";

import { MobileAppBar } from "../../layouts/MobileAppBar";
import { MobileScroll } from "../../layouts/PageMain";
import { TicketListBody } from "./TicketListBody";
import { useTicketList } from "./useTicketList";

/** §6.25 on the phone: the queue stacked under a back-affording app bar (reached from More). */
export function TicketListMobile() {
  const { t } = useTranslation("adminTickets");
  const list = useTicketList();

  return (
    <>
      <MobileAppBar title={t("title")} showBack />
      <MobileScroll padFor="tabbar">
        <div className="px-4 py-4">
          <TicketListBody list={list} />
        </div>
      </MobileScroll>
    </>
  );
}
