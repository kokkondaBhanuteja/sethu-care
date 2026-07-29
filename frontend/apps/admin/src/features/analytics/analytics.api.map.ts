// Pure mapper from the generated analytics payload (@sethu/api-client) onto this feature's
// normative shape — every field copied explicitly so a contract drift is a compile error here
// rather than an undefined on a screen.

import type {
  AnalyticsSummary as ApiAnalyticsSummary,
  MetricDelta as ApiMetricDelta,
} from "@sethu/api-client";

import {
  ZONE_HEALTH,
  type AnalyticsSummary,
  type MetricDelta,
  type ZoneHealth,
} from "./analytics.types";

/** The wire carries every delta as a signed number plus `isGood`; the view formats by the metric. */
function mapDelta(payload: ApiMetricDelta): MetricDelta {
  return { value: payload.value, isGood: payload.isGood };
}

/** The server sets the band; an unrecognised one reads as `good` rather than alarming an operator
 *  about a zone the contract has simply grown a new word for. */
function mapZoneHealth(value: string): ZoneHealth {
  return (Object.values(ZONE_HEALTH) as readonly string[]).includes(value)
    ? (value as ZoneHealth)
    : ZONE_HEALTH.good;
}

export function mapAnalyticsSummary(payload: ApiAnalyticsSummary): AnalyticsSummary {
  return {
    bookings: payload.bookings,
    bookingsDelta: mapDelta(payload.bookingsDelta),
    bookingsSparkline: payload.bookingsSparkline,
    revenuePaise: payload.revenuePaise,
    revenueDelta: mapDelta(payload.revenueDelta),
    completionRate: payload.completionRate,
    completionDelta: mapDelta(payload.completionDelta),
    avgAssignMs: payload.avgAssignMs,
    avgAssignDelta: mapDelta(payload.avgAssignDelta),
    activeProviders: payload.activeProviders,
    activeProvidersDelta: mapDelta(payload.activeProvidersDelta),
    cancellationRate: payload.cancellationRate,
    cancellationDelta: mapDelta(payload.cancellationDelta),
    avgRating: payload.avgRating,
    avgRatingDelta: mapDelta(payload.avgRatingDelta),
    adminVerifiedCompletions: payload.adminVerifiedCompletions,
    adminVerifiedDelta: mapDelta(payload.adminVerifiedDelta),
    escalations: payload.escalations,
    escalationsDelta: mapDelta(payload.escalationsDelta),
    avgAckMs: payload.avgAckMs,
    avgAckDelta: mapDelta(payload.avgAckDelta),
    topServices: payload.topServices.map((row) => ({ service: row.service, count: row.count })),
    // The wire carries the reason CODE, never prose — this console owns the wording, in three
    // locales, and a server-composed English sentence could not be shown in two of them.
    cancellationReasons: payload.cancellationReasons.map((row) => ({
      reasonCode: row.reasonCode,
      count: row.count,
    })),
    zones: payload.zones.map((row) => ({
      zone: row.zone,
      jobs: row.jobs,
      completionRate: row.completionRate,
      health: mapZoneHealth(row.health),
    })),
    updatedAt: payload.updatedAt,
  };
}
