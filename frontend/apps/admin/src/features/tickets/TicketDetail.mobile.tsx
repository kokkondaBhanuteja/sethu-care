import { useTranslation } from "@sethu/i18n";

import { MobileAppBar } from "../../layouts/MobileAppBar";
import { MobileScroll } from "../../layouts/PageMain";
import { TicketDetailContent } from "./TicketDetailContent";

/** §6.26 on the phone: the conversation stacked under a back-affording app bar. */
export function TicketDetailMobile({ ticketId }: { ticketId: string }) {
  const { t } = useTranslation("adminTickets");

  return (
    <>
      <MobileAppBar title={t("detail.title")} showBack />
      <MobileScroll padFor="tabbar">
        <div className="px-4 py-4">
          <TicketDetailContent ticketId={ticketId} />
        </div>
      </MobileScroll>
    </>
  );
}
