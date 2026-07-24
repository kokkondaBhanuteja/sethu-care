import { useState } from "react";
import { useQuery, type UseQueryResult } from "@tanstack/react-query";

import { fetchAnalyticsSummary } from "./analytics.api";
import { ANALYTICS_QUERY_KEYS, ANALYTICS_STALE_MS } from "./analytics.constants";
import { ANALYTICS_PERIODS, type AnalyticsPeriod, type AnalyticsSummary } from "./analytics.types";

export interface UseAnalyticsResult {
  readonly period: AnalyticsPeriod;
  setPeriod: (period: AnalyticsPeriod) => void;
  readonly query: UseQueryResult<AnalyticsSummary>;
}

/**
 * Both shells read the summary through this one hook — the period switch and the 5-minute cache
 * live here, so neither desktop nor mobile owns a rule the other could drift from. Switching period
 * is a cache hit (keyed by period), never a blank refetch.
 */
export function useAnalytics(): UseAnalyticsResult {
  const [period, setPeriod] = useState<AnalyticsPeriod>(ANALYTICS_PERIODS.today);

  const query = useQuery({
    queryKey: ANALYTICS_QUERY_KEYS.summary(period),
    queryFn: ({ signal }) => fetchAnalyticsSummary(period, signal),
    staleTime: ANALYTICS_STALE_MS,
  });

  return { period, setPeriod, query };
}
