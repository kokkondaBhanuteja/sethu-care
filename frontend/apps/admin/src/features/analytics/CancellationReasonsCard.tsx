import { CircleSlash } from "lucide-react";
import { useTranslation } from "@sethu/i18n";

import { AnalyticsCard } from "./AnalyticsCard";
import { UNSPECIFIED_CANCELLATION_REASON } from "./analytics.constants";
import type { CancellationReason } from "./analytics.types";

/**
 * CANCELLATION REASONS — the §6.28 count list. Plain reason · count rows, no bars: the ranking and
 * the magnitude are both carried by the number, and a bar here would only compete with TOP SERVICES.
 *
 * The labels come from `adminBookingActions:cancel.reason.*` — the SAME map the cancel form offers —
 * so this screen shows an operator the exact words they picked when they cancelled, rather than a
 * second wording of the same vocabulary that could drift from it.
 */
export function CancellationReasonsCard({ reasons }: { reasons: readonly CancellationReason[] }) {
  const { t } = useTranslation("adminAnalytics");
  const { t: tActions } = useTranslation("adminBookingActions");

  return (
    <AnalyticsCard
      icon={<CircleSlash />}
      accent="amber"
      title={t("breakdowns.cancellationReasons")}
    >
      <ul className="flex flex-col gap-2">
        {reasons.map((entry) => (
          <li key={entry.reasonCode} className="flex items-center justify-between gap-3">
            <span className="min-w-0 truncate text-label text-text-1">
              {entry.reasonCode === UNSPECIFIED_CANCELLATION_REASON
                ? t("breakdowns.reasonUnspecified")
                : tActions(`cancel.reason.${entry.reasonCode}`)}
            </span>
            <span className="shrink-0 text-label font-medium tabular-nums text-text-1">
              {entry.count}
            </span>
          </li>
        ))}
      </ul>
    </AnalyticsCard>
  );
}
