import { useTranslation } from "@sethu/i18n";

import { CategoryPill, PriorityPill, SlaIndicator } from "./TicketPills";
import type { TicketDetail } from "./tickets.types";

/** The §6.26 detail header: subject and reference, status, then the category / priority / SLA tags. */
export function TicketHeader({ ticket }: { ticket: TicketDetail }) {
  const { t } = useTranslation("adminTickets");

  return (
    <div>
      <h1 className="text-title font-semibold text-ink">{ticket.subject}</h1>
      <p className="mt-1 text-caption text-text-3">
        {ticket.reference} · {t(`segments.${ticket.status}`)}
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <CategoryPill category={ticket.category} />
        <PriorityPill priority={ticket.priority} />
        <SlaIndicator state={ticket.slaState} />
      </div>
    </div>
  );
}
