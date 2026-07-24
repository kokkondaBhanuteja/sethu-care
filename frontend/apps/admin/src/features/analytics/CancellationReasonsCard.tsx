import { CircleSlash } from "lucide-react";
import { useTranslation } from "@sethu/i18n";

import { AnalyticsCard } from "./AnalyticsCard";
import type { CancellationReason } from "./analytics.types";

/**
 * CANCELLATION REASONS — the §6.28 count list. Plain reason · count rows, no bars: the ranking and
 * the magnitude are both carried by the number, and a bar here would only compete with TOP SERVICES.
 */
export function CancellationReasonsCard({ reasons }: { reasons: readonly CancellationReason[] }) {
  const { t } = useTranslation("adminAnalytics");

  return (
    <AnalyticsCard
      icon={<CircleSlash />}
      accent="amber"
      title={t("breakdowns.cancellationReasons")}
    >
      <ul className="flex flex-col gap-2">
        {reasons.map((entry) => (
          <li key={entry.reason} className="flex items-center justify-between gap-3">
            <span className="min-w-0 truncate text-label text-text-1">{entry.reason}</span>
            <span className="shrink-0 text-label font-medium tabular-nums text-text-1">
              {entry.count}
            </span>
          </li>
        ))}
      </ul>
    </AnalyticsCard>
  );
}
