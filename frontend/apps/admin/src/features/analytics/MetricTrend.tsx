import { useTranslation } from "@sethu/i18n";
import { cn } from "@sethu/ui-web";

import type { MetricDelta } from "./analytics.types";

export interface MetricTrendProps {
  delta: MetricDelta;
  /** Formats the magnitude in the metric's own unit — "12%", "40s", "3". */
  format: (magnitude: number) => string;
}

/**
 * The ▲/▼ delta line under a metric. Colour is SEMANTIC, never directional: a rising cancellation
 * rate or assignment time is bad news, so its up-arrow is red (spec §6.5/§6.28). The glyph alone
 * announces as a bare triangle, so the direction word and a "better"/"worse" tone carry the meaning
 * for assistive tech. A zero delta is the em dash — "no change" — matching the sketch's `—`.
 *
 * Candidate for promotion to a shared `components/ui/MetricTrend` alongside the dashboard's inline
 * `TrendLine` (features/dashboard/KpiTiles.tsx): the two render the same semantic delta.
 */
export function MetricTrend({ delta, format }: MetricTrendProps) {
  const { t } = useTranslation("adminAnalytics");

  if (delta.value === 0) {
    return (
      <span className="text-xs font-medium text-faint">
        <span aria-hidden>—</span>
        <span className="sr-only">{t("metrics.noChange")}</span>
      </span>
    );
  }

  const direction = delta.value > 0 ? "up" : "down";
  const magnitude = format(Math.abs(delta.value));

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 text-xs font-semibold",
        delta.isGood ? "text-success-fg" : "text-danger-fg",
      )}
    >
      <span aria-hidden>{direction === "up" ? "▲" : "▼"}</span>
      <span className="sr-only">
        {t(direction === "up" ? "metrics.up" : "metrics.down")} {magnitude},{" "}
        {t(delta.isGood ? "metrics.better" : "metrics.worse")}
      </span>
      <span aria-hidden>{magnitude}</span>
    </span>
  );
}
