import {
  ANALYTICS_PERIODS,
  ZONE_HEALTH,
  type AnalyticsPeriod,
  type ZoneHealth,
} from "./analytics.types";

/** Query keys for the summary. Keyed by period so switching windows is a cache hit, not a refetch. */
export const ANALYTICS_QUERY_KEYS = {
  summary: (period: AnalyticsPeriod) => ["analytics", "summary", period] as const,
};

/** The segment labels for the Today / Week / Month switch. */
export const PERIOD_LABEL_KEYS: Record<AnalyticsPeriod, string> = {
  [ANALYTICS_PERIODS.today]: "period.today",
  [ANALYTICS_PERIODS.week]: "period.week",
  [ANALYTICS_PERIODS.month]: "period.month",
};

/**
 * The zone health dot: a token dot colour plus its caption key. Colour never carries meaning alone
 * (spec §4.8), so every dot ships an sr-only word — good / watch / at risk.
 */
export const ZONE_HEALTH_PRESENTATION: Record<
  ZoneHealth,
  { readonly dotClassName: string; readonly labelKey: string }
> = {
  [ZONE_HEALTH.good]: { dotClassName: "bg-success-fg", labelKey: "zones.healthGood" },
  [ZONE_HEALTH.watch]: { dotClassName: "bg-warning-fg", labelKey: "zones.healthWatch" },
  [ZONE_HEALTH.risk]: { dotClassName: "bg-danger-fg", labelKey: "zones.healthRisk" },
};

/** Spec §6.28: cached 5 minutes; the refresh control forces revalidation. */
export const ANALYTICS_STALE_MS = 5 * 60 * 1000;

/**
 * The reason the server sends for a cancellation it has no recorded code for — anything cancelled
 * outside the rescue flow. It is grouped rather than dropped, because a silently smaller total
 * would misstate the cancellation picture; it is the one code with no entry in the cancel form's
 * vocabulary, so the card labels it from this feature's own namespace.
 */
export const UNSPECIFIED_CANCELLATION_REASON = "unspecified";
