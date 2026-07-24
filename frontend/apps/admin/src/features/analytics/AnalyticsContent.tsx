import { LineChart } from "lucide-react";
import { useTranslation } from "@sethu/i18n";
import type { UseQueryResult } from "@tanstack/react-query";

import { QueryBoundary } from "../../components/states/QueryBoundary";
import { EmptyState } from "../../components/ui/EmptyState";
import { AnalyticsFooter } from "./AnalyticsFooter";
import { AnalyticsMetrics } from "./AnalyticsMetrics";
import { AnalyticsSkeleton } from "./AnalyticsSkeletons";
import { CancellationReasonsCard } from "./CancellationReasonsCard";
import { TopServicesCard } from "./TopServicesCard";
import { ZonePerformanceCard } from "./ZonePerformanceCard";
import type { AnalyticsSummary } from "./analytics.types";

/**
 * The §6.28 body both shells render over the one `useAnalytics` query: the metric set, the three
 * breakdowns, then the desktop-reports footer. The four §4.10 states come from QueryBoundary — a
 * period with no data (new business) is the genuine empty, distinct from a failed load.
 */
export function AnalyticsContent({ query }: { query: UseQueryResult<AnalyticsSummary> }) {
  const { t } = useTranslation("adminAnalytics");

  return (
    <QueryBoundary
      query={query}
      skeleton={<AnalyticsSkeleton />}
      isEmpty={(summary) => summary.bookings === 0}
      empty={
        <EmptyState icon={LineChart} title={t("state.emptyTitle")} body={t("state.emptyBody")} />
      }
    >
      {(summary) => (
        <div className="flex flex-col gap-6">
          <AnalyticsMetrics summary={summary} />
          <div className="grid gap-4 lg:grid-cols-2 xl:grid-cols-3">
            <TopServicesCard services={summary.topServices} />
            <CancellationReasonsCard reasons={summary.cancellationReasons} />
            <ZonePerformanceCard zones={summary.zones} />
          </div>
          <AnalyticsFooter />
        </div>
      )}
    </QueryBoundary>
  );
}
