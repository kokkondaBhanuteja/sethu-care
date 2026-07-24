import { ClipboardList, UserRound } from "lucide-react";
import { Link } from "react-router";
import { useTranslation } from "@sethu/i18n";

import { Icon } from "../../components/ui/Icon";
import { ROUTES } from "../../routes/routes.constants";
import type { TicketDetail } from "./tickets.types";

const CHIP =
  "inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-3 py-1.5 text-label text-ink transition-colors hover:bg-inset focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** The §6.26 context links — the customer's profile and the linked booking, when there is one. */
export function TicketLinksCard({ ticket }: { ticket: TicketDetail }) {
  const { t } = useTranslation("adminTickets");

  return (
    <div className="flex flex-wrap gap-2">
      {ticket.customerId ? (
        <Link to={ROUTES.customerDetail(ticket.customerId)} className={CHIP}>
          <Icon glyph={UserRound} size="sm" />
          {t("links.customer", { name: ticket.customerName })}
        </Link>
      ) : (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-inset px-3 py-1.5 text-label text-text-3">
          <Icon glyph={UserRound} size="sm" />
          {ticket.customerName}
        </span>
      )}
      {ticket.linkedBookingId && ticket.linkedBookingRef ? (
        <Link to={ROUTES.bookingDetail(ticket.linkedBookingId)} className={CHIP}>
          <Icon glyph={ClipboardList} size="sm" />
          {t("links.booking", { reference: ticket.linkedBookingRef })}
        </Link>
      ) : null}
    </div>
  );
}
