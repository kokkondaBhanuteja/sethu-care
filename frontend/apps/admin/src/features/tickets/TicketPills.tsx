import { useTranslation } from "@sethu/i18n";

import { cx } from "../../lib/cx";
import { Pill } from "../../components/ui/Pill";
import {
  CATEGORY_LABEL_KEYS,
  CATEGORY_TONE,
  PRIORITY_LABEL_KEYS,
  PRIORITY_TONE,
  SLA_PRESENTATION,
} from "./tickets.constants";
import type { SlaState, TicketCategory, TicketPriority } from "./tickets.types";

/** The category tag — neutral except Safety, which is danger and never missed (§6.25). */
export function CategoryPill({ category }: { category: TicketCategory }) {
  const { t } = useTranslation("adminTickets");
  return <Pill tone={CATEGORY_TONE[category]}>{t(CATEGORY_LABEL_KEYS[category])}</Pill>;
}

/** The priority tag — urgent danger, high amber, the rest neutral. */
export function PriorityPill({ priority }: { priority: TicketPriority }) {
  const { t } = useTranslation("adminTickets");
  return <Pill tone={PRIORITY_TONE[priority]}>{t(PRIORITY_LABEL_KEYS[priority])}</Pill>;
}

/** The SLA health dot + word — colour never stands alone (§4.8). */
export function SlaIndicator({ state }: { state: SlaState }) {
  const { t } = useTranslation("adminTickets");
  const presentation = SLA_PRESENTATION[state];
  return (
    <span className="inline-flex shrink-0 items-center gap-1">
      <span aria-hidden className={cx("size-2 rounded-full", presentation.dotClassName)} />
      <span className="text-caption text-text-3">{t(presentation.labelKey)}</span>
    </span>
  );
}
