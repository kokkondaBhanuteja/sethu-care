import { CalendarDays, ChevronRight } from "lucide-react";
import { formatRupeeString } from "@sethu/domain";
import { useTranslation } from "@sethu/i18n";
import { Tabs, TabsList, TabsTrigger, cn } from "@sethu/ui-web";

import type { HistoryEntry, HistoryGroups } from "./history.api";

export interface HistoryBodyProps {
  groups: HistoryGroups;
  tab: "active" | "completed";
  onTabChange: (tab: "active" | "completed") => void;
  onOpen: (bookingId: string) => void;
}

/** Props-only. Both tabs and both empties are one arg away in Storybook. */
export function HistoryBody({ groups, tab, onTabChange, onOpen }: HistoryBodyProps) {
  const { t } = useTranslation("booking");
  const entries = tab === "active" ? groups.active : groups.completed;

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-3 p-4 sm:px-6">
      {/* TWO TABS, not three. D4: cancelled and failed bookings are not shown to the customer at all,
          so there is no tab for them to sit in. */}
      <Tabs value={tab} onValueChange={(next) => onTabChange(next as "active" | "completed")}>
        <TabsList className="w-full">
          <TabsTrigger value="active" className="flex-1">
            {t("history.active")}
          </TabsTrigger>
          <TabsTrigger value="completed" className="flex-1">
            {t("status.completed")}
          </TabsTrigger>
        </TabsList>
      </Tabs>

      {entries.length === 0 ? (
        <p className="rounded-card border border-border bg-surface p-6 text-center text-sm text-muted">
          {/* Two distinct empties: nothing in progress is normal, nothing ever completed is a different
              fact. One shared "nothing here" would blur them. */}
          {tab === "active" ? t("history.emptyActive") : t("history.emptyCompleted")}
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {entries.map((entry) => (
            <li key={entry.bookingId}>
              <HistoryRow entry={entry} onOpen={() => onOpen(entry.bookingId)} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function HistoryRow({ entry, onOpen }: { entry: HistoryEntry; onOpen: () => void }) {
  const { t } = useTranslation("booking");

  return (
    <button
      type="button"
      onClick={onOpen}
      className={cn(
        "flex w-full items-center gap-3 rounded-card border border-border bg-surface p-4 text-left",
        "focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none hover:bg-inset",
      )}
    >
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate text-base font-medium text-ink">{entry.serviceName}</span>
        <span className="flex items-center gap-1.5 text-sm text-muted">
          <CalendarDays className="size-3.5 shrink-0" aria-hidden="true" />
          {/* Localised date formatting, so a Telugu screen does not show an English month. */}
          {entry.createdAt.toLocaleDateString(undefined, {
            day: "numeric",
            month: "short",
            year: "numeric",
          })}
          {entry.city ? ` · ${entry.city}` : ""}
        </span>
        <span className="text-sm text-muted">
          {stateLabel(entry, t)}
          {/* Who is coming, on the LIST row. This is what B1 step 4 unlocked — before the summary
              carried it, showing this meant a detail fetch per row. */}
          {entry.technicianName ? ` · ${entry.technicianName}` : ""}
        </span>

        {/* Paid is worth stating on a completed row: it is the question a customer opens this list to
            answer. Anything else (PENDING, or absent because no collection exists yet) says nothing,
            rather than inventing a status. */}
        {entry.paymentStatus === "PAID" || entry.paymentStatus === "CAPTURED" ? (
          <span className="text-sm text-success-fg">{t("payment.statusPaid")}</span>
        ) : null}
      </span>

      {/* The server sends a bare decimal here ("599.00"), not paise and not a formatted amount — so it
          needs the currency symbol adding, or the row reads as a number with no unit. */}
      {entry.quotedTotal ? (
        <span className="shrink-0 font-semibold text-ink">
          {formatRupeeString(entry.quotedTotal)}
        </span>
      ) : null}

      <ChevronRight className="size-4 shrink-0 text-faint" aria-hidden="true" />
    </button>
  );
}

/** Reuses the `booking` namespace's status vocabulary rather than inventing a second one. */
function stateLabel(entry: HistoryEntry, t: (key: string) => string): string {
  switch (entry.state) {
    case "SEARCHING":
      return t("status.searching");
    case "ASSIGNED":
      return t("status.assigned");
    case "EN_ROUTE":
      return t("status.enRoute");
    case "ARRIVED":
      return t("status.arrived");
    case "IN_PROGRESS":
    case "AWAITING_COMPLETION":
      return t("status.inProgress");
    case "COMPLETED":
      return t("status.completed");
    default:
      return t("status.pending");
  }
}
