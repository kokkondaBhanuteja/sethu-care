import { BarChart3 } from "lucide-react";
import { useTranslation } from "@sethu/i18n";
import { ProgressBar } from "@sethu/ui-web";

import { AnalyticsCard } from "./AnalyticsCard";
import type { ServiceVolume } from "./analytics.types";

/**
 * TOP SERVICES — the §6.28 horizontal-bar breakdown. Each bar is scaled against the busiest service
 * (not an absolute axis), because the question here is "which services dominate?", not "how many
 * exactly?". The count sits at the end of the row; the bar carries the full sentence for AT.
 */
export function TopServicesCard({ services }: { services: readonly ServiceVolume[] }) {
  const { t } = useTranslation("adminAnalytics");
  const max = Math.max(...services.map((service) => service.count), 1);

  return (
    <AnalyticsCard icon={<BarChart3 />} accent="blue" title={t("breakdowns.topServices")}>
      <ul className="flex flex-col gap-3">
        {services.map((service) => (
          <li key={service.service} className="flex items-center gap-3">
            <span className="w-28 shrink-0 truncate text-label text-text-1">{service.service}</span>
            <ProgressBar
              className="flex-1"
              value={(service.count / max) * 100}
              label={t("breakdowns.serviceBar", { service: service.service, count: service.count })}
              tone="brand"
            />
            <span className="w-12 shrink-0 text-right text-label font-medium tabular-nums text-text-1">
              {service.count}
            </span>
          </li>
        ))}
      </ul>
    </AnalyticsCard>
  );
}
