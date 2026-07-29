import type { ReactNode } from "react";
import {
  BadgeCheck,
  CircleSlash,
  ClipboardList,
  Clock,
  ShieldCheck,
  Star,
  Timer,
  TriangleAlert,
  Users,
  Wallet,
} from "lucide-react";
import { useTranslation } from "@sethu/i18n";
import { IconChip, KpiTile, Sparkline, type IconChipProps } from "@sethu/ui-web";

import { formatDuration, formatMoneyCompact, formatPercent } from "../../lib/format";
import { MetricTrend } from "./MetricTrend";
import type { AnalyticsSummary, MetricDelta } from "./analytics.types";

interface MetricView {
  readonly key: string;
  readonly label: string;
  readonly value: string;
  readonly icon: ReactNode;
  readonly accent: IconChipProps["accent"];
  readonly delta: MetricDelta;
  readonly formatDelta: (magnitude: number) => string;
}

const count = (magnitude: number) => String(Math.round(magnitude));
const rating = (magnitude: number) => magnitude.toFixed(1);

/**
 * The §6.28 metric set: Bookings featured with its sparkline, the other nine as a KpiTile grid.
 * Every figure is formatted through lib/format, every movement is a semantic MetricTrend. Two tiles
 * per row on a phone, widening from `sm:`/`lg:` up.
 */
export function AnalyticsMetrics({ summary }: { summary: AnalyticsSummary }) {
  const { t } = useTranslation("adminAnalytics");

  const secondary: readonly MetricView[] = [
    {
      key: "revenue",
      label: t("metrics.revenue"),
      value: formatMoneyCompact(summary.revenuePaise),
      icon: <Wallet />,
      accent: "green",
      delta: summary.revenueDelta,
      formatDelta: formatPercent,
    },
    {
      key: "completion",
      label: t("metrics.completion"),
      value: formatPercent(summary.completionRate),
      icon: <ShieldCheck />,
      accent: "purple",
      delta: summary.completionDelta,
      formatDelta: formatPercent,
    },
    {
      key: "avgAssign",
      label: t("metrics.avgAssign"),
      value: formatDuration(summary.avgAssignMs),
      icon: <Timer />,
      accent: "amber",
      delta: summary.avgAssignDelta,
      formatDelta: formatDuration,
    },
    {
      key: "providers",
      label: t("metrics.activeProviders"),
      value: count(summary.activeProviders),
      icon: <Users />,
      accent: "teal",
      delta: summary.activeProvidersDelta,
      formatDelta: count,
    },
    {
      key: "cancellation",
      label: t("metrics.cancellation"),
      value: formatPercent(summary.cancellationRate),
      icon: <CircleSlash />,
      accent: "red",
      delta: summary.cancellationDelta,
      formatDelta: formatPercent,
    },
    {
      key: "rating",
      label: t("metrics.avgRating"),
      value: rating(summary.avgRating),
      icon: <Star />,
      accent: "amber",
      delta: summary.avgRatingDelta,
      formatDelta: rating,
    },
    {
      key: "adminVerified",
      label: t("metrics.adminVerified"),
      value: count(summary.adminVerifiedCompletions),
      icon: <BadgeCheck />,
      accent: "purple",
      delta: summary.adminVerifiedDelta,
      formatDelta: count,
    },
    {
      key: "escalations",
      label: t("metrics.escalations"),
      value: count(summary.escalations),
      icon: <TriangleAlert />,
      accent: "red",
      delta: summary.escalationsDelta,
      formatDelta: count,
    },
    {
      key: "avgAck",
      label: t("metrics.avgAck"),
      value: formatDuration(summary.avgAckMs),
      icon: <Clock />,
      accent: "teal",
      delta: summary.avgAckDelta,
      formatDelta: formatDuration,
    },
  ];

  return (
    <div className="flex flex-col gap-4" role="group" aria-label={t("metrics.sectionLabel")}>
      <div className="rounded-card border border-border bg-surface p-4 shadow-card sm:p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <IconChip accent="blue" look="solid">
              <ClipboardList />
            </IconChip>
            <div className="min-w-0">
              <p className="text-sm font-medium text-muted">{t("metrics.bookings")}</p>
              <p className="text-kpi font-semibold text-ink">{count(summary.bookings)}</p>
            </div>
          </div>
          <MetricTrend delta={summary.bookingsDelta} format={formatPercent} />
        </div>
        {summary.bookingsSparkline.length >= 2 ? (
          <Sparkline
            values={summary.bookingsSparkline}
            label={t("metrics.bookingsTrend")}
            tone={summary.bookingsDelta.isGood ? "success" : "danger"}
            className="mt-4"
          />
        ) : null}
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-3">
        {secondary.map((metric) => (
          <KpiTile
            key={metric.key}
            label={metric.label}
            value={metric.value}
            icon={metric.icon}
            accent={metric.accent}
            delta={<MetricTrend delta={metric.delta} format={metric.formatDelta} />}
          />
        ))}
      </div>
    </div>
  );
}
