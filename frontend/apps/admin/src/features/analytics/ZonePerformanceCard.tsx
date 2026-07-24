import { MapPin } from "lucide-react";
import { useTranslation } from "@sethu/i18n";

import { cx } from "../../lib/cx";
import { formatPercent } from "../../lib/format";
import { AnalyticsCard } from "./AnalyticsCard";
import { ZONE_HEALTH_PRESENTATION } from "./analytics.constants";
import type { ZonePerformance } from "./analytics.types";

/**
 * ZONE PERFORMANCE — the §6.28 zone list: name · jobs · completion · a health dot. Colour never
 * stands alone (spec §4.8), so the dot ships an sr-only word (good / watch / at risk) beside it.
 */
export function ZonePerformanceCard({ zones }: { zones: readonly ZonePerformance[] }) {
  const { t } = useTranslation("adminAnalytics");

  return (
    <AnalyticsCard icon={<MapPin />} accent="teal" title={t("breakdowns.zonePerformance")}>
      <ul className="flex flex-col gap-3">
        {zones.map((zone) => {
          const health = ZONE_HEALTH_PRESENTATION[zone.health];
          return (
            <li key={zone.zone} className="flex items-center gap-3">
              <span className="min-w-0 flex-1 truncate text-label text-text-1">{zone.zone}</span>
              <span className="shrink-0 text-label tabular-nums text-text-3">
                {t("zones.jobs", { count: zone.jobs })}
              </span>
              <span className="w-12 shrink-0 text-right text-label font-medium tabular-nums text-text-1">
                {formatPercent(zone.completionRate)}
              </span>
              <span className="flex shrink-0 items-center">
                <span aria-hidden className={cx("size-2 rounded-full", health.dotClassName)} />
                <span className="sr-only">{t(health.labelKey)}</span>
              </span>
            </li>
          );
        })}
      </ul>
    </AnalyticsCard>
  );
}
