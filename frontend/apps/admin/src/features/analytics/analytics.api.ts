import { fetchAnalyticsSummaryMock } from "./analytics.mock";
import type { AnalyticsPeriod, AnalyticsSummary } from "./analytics.types";

// The one boundary between the Analytics screen and its data.
//
// `GET /ops/analytics/summary` is still on the backend's list (docs/admin-api-contract.md,
// "MISSING — v1.1"), so this reads the mock in every mode today. When the endpoint lands, add the
// real branch here exactly as dashboard.api.ts does — `env.useMocks` guard → sdk call → pure mapper
// → AnalyticsSummary — and nothing above this file changes.
export async function fetchAnalyticsSummary(
  period: AnalyticsPeriod,
  signal?: AbortSignal,
): Promise<AnalyticsSummary> {
  return fetchAnalyticsSummaryMock(period, signal);
}
