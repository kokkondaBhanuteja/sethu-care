import { mockRead } from "../../mocks/mockTransport";
import { ANALYTICS_SUMMARIES, EMPTY_SUMMARY } from "./analytics.fixtures";
import type { AnalyticsPeriod, AnalyticsSummary } from "./analytics.types";

/** The mock summary for a period, honouring VITE_MOCK_MODE (error / empty / slow) like every read. */
export async function fetchAnalyticsSummaryMock(
  period: AnalyticsPeriod,
  signal?: AbortSignal,
): Promise<AnalyticsSummary> {
  return mockRead(() => ANALYTICS_SUMMARIES[period], {
    ...(signal ? { signal } : {}),
    emptyValue: EMPTY_SUMMARY,
  });
}
