import { ChartColumn } from "lucide-react";
import { useTranslation } from "@sethu/i18n";

import { formatMoneyCompact, formatPercent } from "../../lib/format";
import { CustomerSection } from "./CustomerSection";
import type { CustomerStats } from "./customers.types";

/** The §6.24 lifetime stats block — the numbers that frame a support conversation before it starts. */
export function CustomerStatsCard({ stats }: { stats: CustomerStats }) {
  const { t } = useTranslation("adminCustomers");

  const items = [
    { label: t("stats.totalBookings"), value: String(stats.totalBookings) },
    { label: t("stats.completed"), value: String(stats.completedBookings) },
    { label: t("stats.cancelled"), value: String(stats.cancelledBookings) },
    { label: t("stats.cancellationRate"), value: formatPercent(stats.cancellationRate) },
    { label: t("stats.lifetimeValue"), value: formatMoneyCompact(stats.lifetimeValuePaise) },
    { label: t("stats.avgRating"), value: stats.avgRatingGiven.toFixed(1) },
  ];

  return (
    <CustomerSection icon={<ChartColumn />} accent="purple" title={t("stats.title")}>
      <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3">
        {items.map((item) => (
          <div key={item.label}>
            <dt className="text-caption text-text-3">{item.label}</dt>
            <dd className="text-body font-semibold text-ink">{item.value}</dd>
          </div>
        ))}
      </dl>
    </CustomerSection>
  );
}
