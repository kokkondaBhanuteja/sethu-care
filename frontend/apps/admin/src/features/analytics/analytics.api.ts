import { opsAnalyticsSummary } from "@sethu/api-client";

import { env } from "../../lib/env";
import { normalizeError } from "../../lib/http/apiError";
import { mapAnalyticsSummary } from "./analytics.api.map";
import { fetchAnalyticsSummaryMock } from "./analytics.mock";
import type { AnalyticsPeriod, AnalyticsSummary } from "./analytics.types";

// The one boundary between the Analytics screen and its data.
//
// `GET /ops/analytics/summary` is REAL (backend internal/ops/analytics.go): with mocks off the read
// is sdk call → pure mapper → AnalyticsSummary. The mock branch is untouched, so unit tests and the
// designed-state walks behave exactly as before — nothing above this file changed.
//
// The period vocabulary is shared literal-for-literal with the server (`today | week | month`), so
// it travels as-is; a value the server does not serve is a 400, never a silent fallback to today.
export async function fetchAnalyticsSummary(
  period: AnalyticsPeriod,
  signal?: AbortSignal,
): Promise<AnalyticsSummary> {
  try {
    if (env.useMocks) return await fetchAnalyticsSummaryMock(period, signal);

    const result = await opsAnalyticsSummary({ query: { period }, signal });
    if (result.data === undefined) throw result.response;
    return mapAnalyticsSummary(result.data);
  } catch (thrown) {
    throw normalizeError(thrown, "The analytics summary could not be loaded.");
  }
}
