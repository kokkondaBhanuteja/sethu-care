import { useTranslation } from "@sethu/i18n";

import { Skeleton } from "../../components/ui/Skeleton";

/** Mirrors the detail layout — header, thread, composer — so it does not reflow on arrival. */
export function TicketDetailSkeleton() {
  const { t } = useTranslation("adminTickets");

  return (
    <div className="flex flex-col gap-6" role="status" aria-busy aria-label={t("detail.loading")}>
      <Skeleton className="h-16 rounded-card" />
      <Skeleton className="h-64 rounded-card" />
      <Skeleton className="h-28 rounded-card" />
    </div>
  );
}
