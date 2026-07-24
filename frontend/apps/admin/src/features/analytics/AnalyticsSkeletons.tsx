import { useTranslation } from "@sethu/i18n";

import { Skeleton } from "../../components/ui/Skeleton";

const SECONDARY_METRIC_COUNT = 9;
const BREAKDOWN_COUNT = 3;

/** Mirrors the loaded layout — featured tile, the metric grid, the three breakdown cards — so the
 *  numbers land in place rather than reflowing when the data arrives. */
export function AnalyticsSkeleton() {
  const { t } = useTranslation("adminAnalytics");

  return (
    <div className="flex flex-col gap-4" role="status" aria-busy aria-label={t("state.loading")}>
      <Skeleton className="h-40 rounded-card" />
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-3">
        {Array.from({ length: SECONDARY_METRIC_COUNT }, (_unused, index) => (
          <Skeleton key={index} className="h-28 rounded-card" />
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-2 xl:grid-cols-3">
        {Array.from({ length: BREAKDOWN_COUNT }, (_unused, index) => (
          <Skeleton key={index} className="h-52 rounded-card" />
        ))}
      </div>
    </div>
  );
}
