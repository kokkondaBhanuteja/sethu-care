import { ShieldAlert } from "lucide-react";
import { Link } from "react-router";
import { useTranslation } from "@sethu/i18n";

import { cx } from "../../lib/cx";
import { Icon } from "../../components/ui/Icon";
import { formatAge } from "../../lib/format";
import { ROUTES } from "../../routes/routes.constants";
import { CategoryPill, PriorityPill, SlaIndicator } from "./TicketPills";
import { TICKET_CATEGORIES, type Ticket } from "./tickets.types";

/** One queue row (§6.25): subject, refs, SLA, category/priority, age, and the last-message preview.
 *  A safety ticket wears a danger edge so it reads as distinct even before the category pill. */
export function TicketRow({ ticket }: { ticket: Ticket }) {
  const { t } = useTranslation("adminTickets");
  const isSafety = ticket.category === TICKET_CATEGORIES.safety;

  return (
    <Link
      to={ROUTES.ticketDetail(ticket.id)}
      className={cx(
        "flex flex-col gap-2 rounded-card border bg-surface px-4 py-3 transition-colors hover:bg-inset focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        isSafety ? "border-l-4 border-l-danger-fg border-border" : "border-border",
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            {isSafety ? (
              <Icon glyph={ShieldAlert} size="sm" className="shrink-0 text-danger-fg" />
            ) : null}
            <span className="truncate text-body font-medium text-ink">{ticket.subject}</span>
          </div>
          <span className="block truncate text-caption text-text-3">
            {ticket.reference} · {ticket.customerName}
            {ticket.linkedBookingRef ? ` · ${ticket.linkedBookingRef}` : ""}
          </span>
        </div>
        <SlaIndicator state={ticket.slaState} />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <CategoryPill category={ticket.category} />
        <PriorityPill priority={ticket.priority} />
        <span className="text-caption text-text-3">{formatAge(ticket.createdAt)}</span>
      </div>

      <p className="truncate text-caption text-text-3">
        {t(`lastAuthor.${ticket.lastMessageAuthor}`)}: {ticket.lastMessagePreview}
      </p>
    </Link>
  );
}
