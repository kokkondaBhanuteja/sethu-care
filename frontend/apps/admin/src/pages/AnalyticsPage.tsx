import { useIsDesktop } from "../hooks/useBreakpoint";
import { AnalyticsSummaryDesktop } from "../features/analytics/AnalyticsSummary.desktop";
import { AnalyticsSummaryMobile } from "../features/analytics/AnalyticsSummary.mobile";

/**
 * `/analytics` — the Analytics Summary (spec §6.28). Situational awareness, not analysis: a fixed
 * metric set and three breakdowns over Today / Week / Month, with the deeper cuts kept in Reports.
 *
 * Two shells over one `useAnalytics` hook, on the real `/ops/analytics/summary` endpoint — desktop
 * spreads the breakdowns to three columns, mobile stacks them under a pinned period switch. Only
 * one is ever mounted.
 */
export default function AnalyticsPage() {
  return useIsDesktop() ? <AnalyticsSummaryDesktop /> : <AnalyticsSummaryMobile />;
}
