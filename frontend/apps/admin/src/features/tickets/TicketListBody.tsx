import { MessageSquare } from "lucide-react";
import { useTranslation } from "@sethu/i18n";

import { QueryBoundary } from "../../components/states/QueryBoundary";
import { EmptyState } from "../../components/ui/EmptyState";
import { Segmented } from "../../components/ui/Segmented";
import { SelectInput, type SelectOption } from "../../components/ui/form/SelectInput";
import { SkeletonList } from "../../components/ui/Skeleton";
import { TicketRow } from "./TicketRow";
import { CATEGORY_LABEL_KEYS, CATEGORY_ORDER, SEGMENT_LABEL_KEYS } from "./tickets.constants";
import { TICKET_SEGMENTS, type TicketSegment } from "./tickets.types";
import { CATEGORY_ALL, type UseTicketListResult } from "./useTicketList";

/**
 * The §6.25 queue body both shells share: the Open / Pending / Resolved segment switch (with live
 * counts), a category filter, and the sorted list. The ordering is stated under the controls,
 * because a queue that looks chronological and is not gets misread once and distrusted forever.
 */
export function TicketListBody({ list }: { list: UseTicketListResult }) {
  const { t } = useTranslation("adminTickets");

  const count = (segment: TicketSegment) => list.counts?.[segment] ?? 0;
  const segmentOptions = [
    TICKET_SEGMENTS.open,
    TICKET_SEGMENTS.pending,
    TICKET_SEGMENTS.resolved,
  ].map((segment) => ({
    value: segment,
    label: `${t(SEGMENT_LABEL_KEYS[segment])} ${count(segment)}`,
  }));

  const categoryOptions: SelectOption[] = [
    { value: CATEGORY_ALL, label: t("filters.allCategories") },
    ...CATEGORY_ORDER.map((category) => ({
      value: category,
      label: t(CATEGORY_LABEL_KEYS[category]),
    })),
  ];

  return (
    <div className="flex flex-col gap-4">
      <Segmented<TicketSegment>
        label={t("segments.label")}
        value={list.segment}
        onValueChange={list.setSegment}
        options={segmentOptions}
      />

      <div className="max-w-xs">
        <SelectInput
          label={t("filters.category")}
          options={categoryOptions}
          value={list.category}
          onValueChange={list.setCategory}
        />
      </div>

      <p className="text-caption text-text-3">{t("list.ordering")}</p>

      <QueryBoundary
        query={list.query}
        skeleton={<SkeletonList rows={5} rowClassName="h-row-72" label={t("list.loading")} />}
        isEmpty={(rows) => rows.length === 0}
        empty={
          <EmptyState
            icon={MessageSquare}
            title={t("list.emptyTitle")}
            body={t("list.emptyBody")}
          />
        }
      >
        {(rows) => (
          <ul className="flex flex-col gap-2">
            {rows.map((ticket) => (
              <li key={ticket.id}>
                <TicketRow ticket={ticket} />
              </li>
            ))}
          </ul>
        )}
      </QueryBoundary>
    </div>
  );
}
