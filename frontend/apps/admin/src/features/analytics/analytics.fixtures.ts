import {
  ANALYTICS_PERIODS,
  ZONE_HEALTH,
  type AnalyticsPeriod,
  type AnalyticsSummary,
} from "./analytics.types";

// Deterministic mock summaries, one per period, until `/ops/analytics/summary` lands. The Today
// figures are the spec's §6.28 sketch verbatim (142 bookings, ₹2.1L, 94.2% completion, 3m12s
// assign, 18 providers, 4.1% cancellation, the AC Repair / Plumbing / Electrical bars, the
// Kompally / Gachibowli / Miyapur zones); Week and Month scale the same shape so the switch shows
// a believable change rather than the same screen three times.

// "Now" for the summary is the newest fixture stamp, not the wall clock — the data is dated to the
// approved designs (20 Jul 2026), and a real clock would empty the screen once that date passed.
const UPDATED_AT = "2026-07-20T10:12:00.000Z";

const TODAY: AnalyticsSummary = {
  bookings: 142,
  bookingsDelta: { value: 0.12, isGood: true },
  bookingsSparkline: [98, 112, 105, 120, 118, 131, 142],
  revenuePaise: 21_000_000,
  revenueDelta: { value: 0.08, isGood: true },
  completionRate: 0.942,
  completionDelta: { value: -0.02, isGood: false },
  avgAssignMs: 192_000,
  avgAssignDelta: { value: 40_000, isGood: false },
  activeProviders: 18,
  activeProvidersDelta: { value: 0, isGood: true },
  cancellationRate: 0.041,
  cancellationDelta: { value: 0.006, isGood: false },
  avgRating: 4.6,
  avgRatingDelta: { value: 0.1, isGood: true },
  adminVerifiedCompletions: 3,
  adminVerifiedDelta: { value: 1, isGood: false },
  escalations: 7,
  escalationsDelta: { value: 2, isGood: false },
  avgAckMs: 150_000,
  avgAckDelta: { value: -20_000, isGood: true },
  topServices: [
    { service: "AC Repair", count: 48 },
    { service: "Plumbing", count: 31 },
    { service: "Electrical", count: 22 },
    { service: "Refrigerator", count: 15 },
    { service: "Washing Machine", count: 12 },
  ],
  cancellationReasons: [
    { reasonCode: "no_provider_available", count: 12 },
    { reasonCode: "customer_unreachable", count: 8 },
    { reasonCode: "pricing_dispute", count: 3 },
    { reasonCode: "duplicate_booking", count: 2 },
  ],
  zones: [
    { zone: "Kompally", jobs: 42, completionRate: 0.96, health: ZONE_HEALTH.good },
    { zone: "Gachibowli", jobs: 38, completionRate: 0.94, health: ZONE_HEALTH.good },
    { zone: "Madhapur", jobs: 24, completionRate: 0.9, health: ZONE_HEALTH.watch },
    { zone: "Secunderabad", jobs: 20, completionRate: 0.88, health: ZONE_HEALTH.watch },
    { zone: "Miyapur", jobs: 18, completionRate: 0.81, health: ZONE_HEALTH.risk },
  ],
  updatedAt: UPDATED_AT,
};

const WEEK: AnalyticsSummary = {
  bookings: 980,
  bookingsDelta: { value: 0.06, isGood: true },
  bookingsSparkline: [820, 910, 870, 940, 1010, 960, 980],
  revenuePaise: 147_000_000,
  revenueDelta: { value: 0.05, isGood: true },
  completionRate: 0.951,
  completionDelta: { value: 0.01, isGood: true },
  avgAssignMs: 180_000,
  avgAssignDelta: { value: -8_000, isGood: true },
  activeProviders: 46,
  activeProvidersDelta: { value: 3, isGood: true },
  cancellationRate: 0.038,
  cancellationDelta: { value: -0.003, isGood: true },
  avgRating: 4.7,
  avgRatingDelta: { value: 0.05, isGood: true },
  adminVerifiedCompletions: 14,
  adminVerifiedDelta: { value: 2, isGood: false },
  escalations: 22,
  escalationsDelta: { value: -4, isGood: true },
  avgAckMs: 165_000,
  avgAckDelta: { value: -12_000, isGood: true },
  topServices: [
    { service: "AC Repair", count: 320 },
    { service: "Plumbing", count: 210 },
    { service: "Electrical", count: 150 },
    { service: "Refrigerator", count: 98 },
    { service: "Washing Machine", count: 76 },
  ],
  cancellationReasons: [
    { reasonCode: "no_provider_available", count: 68 },
    { reasonCode: "customer_unreachable", count: 41 },
    { reasonCode: "pricing_dispute", count: 22 },
    { reasonCode: "duplicate_booking", count: 9 },
  ],
  zones: [
    { zone: "Kompally", jobs: 290, completionRate: 0.95, health: ZONE_HEALTH.good },
    { zone: "Gachibowli", jobs: 265, completionRate: 0.94, health: ZONE_HEALTH.good },
    { zone: "Madhapur", jobs: 175, completionRate: 0.91, health: ZONE_HEALTH.good },
    { zone: "Secunderabad", jobs: 140, completionRate: 0.87, health: ZONE_HEALTH.watch },
    { zone: "Miyapur", jobs: 130, completionRate: 0.83, health: ZONE_HEALTH.watch },
  ],
  updatedAt: UPDATED_AT,
};

const MONTH: AnalyticsSummary = {
  bookings: 4_200,
  bookingsDelta: { value: 0.09, isGood: true },
  bookingsSparkline: [980, 1040, 1080, 1100],
  revenuePaise: 630_000_000,
  revenueDelta: { value: 0.08, isGood: true },
  completionRate: 0.948,
  completionDelta: { value: 0.005, isGood: true },
  avgAssignMs: 186_000,
  avgAssignDelta: { value: 2_000, isGood: false },
  activeProviders: 71,
  activeProvidersDelta: { value: 6, isGood: true },
  cancellationRate: 0.041,
  cancellationDelta: { value: 0.002, isGood: false },
  avgRating: 4.6,
  avgRatingDelta: { value: 0, isGood: true },
  adminVerifiedCompletions: 61,
  adminVerifiedDelta: { value: 8, isGood: false },
  escalations: 94,
  escalationsDelta: { value: 10, isGood: false },
  avgAckMs: 172_000,
  avgAckDelta: { value: 5_000, isGood: false },
  topServices: [
    { service: "AC Repair", count: 1_380 },
    { service: "Plumbing", count: 920 },
    { service: "Electrical", count: 640 },
    { service: "Refrigerator", count: 420 },
    { service: "Washing Machine", count: 330 },
  ],
  cancellationReasons: [
    { reasonCode: "no_provider_available", count: 290 },
    { reasonCode: "customer_unreachable", count: 180 },
    { reasonCode: "pricing_dispute", count: 96 },
    { reasonCode: "duplicate_booking", count: 40 },
  ],
  zones: [
    { zone: "Kompally", jobs: 1_240, completionRate: 0.95, health: ZONE_HEALTH.good },
    { zone: "Gachibowli", jobs: 1_120, completionRate: 0.93, health: ZONE_HEALTH.good },
    { zone: "Madhapur", jobs: 740, completionRate: 0.9, health: ZONE_HEALTH.good },
    { zone: "Secunderabad", jobs: 610, completionRate: 0.86, health: ZONE_HEALTH.watch },
    { zone: "Miyapur", jobs: 560, completionRate: 0.82, health: ZONE_HEALTH.watch },
  ],
  updatedAt: UPDATED_AT,
};

export const ANALYTICS_SUMMARIES: Record<AnalyticsPeriod, AnalyticsSummary> = {
  [ANALYTICS_PERIODS.today]: TODAY,
  [ANALYTICS_PERIODS.week]: WEEK,
  [ANALYTICS_PERIODS.month]: MONTH,
};

/** The genuinely-empty summary (new business / no data for the period) — spec §6.28 Empty state. */
export const EMPTY_SUMMARY: AnalyticsSummary = {
  bookings: 0,
  bookingsDelta: { value: 0, isGood: true },
  bookingsSparkline: [],
  revenuePaise: 0,
  revenueDelta: { value: 0, isGood: true },
  completionRate: 0,
  completionDelta: { value: 0, isGood: true },
  avgAssignMs: 0,
  avgAssignDelta: { value: 0, isGood: true },
  activeProviders: 0,
  activeProvidersDelta: { value: 0, isGood: true },
  cancellationRate: 0,
  cancellationDelta: { value: 0, isGood: true },
  avgRating: 0,
  avgRatingDelta: { value: 0, isGood: true },
  adminVerifiedCompletions: 0,
  adminVerifiedDelta: { value: 0, isGood: true },
  escalations: 0,
  escalationsDelta: { value: 0, isGood: true },
  avgAckMs: 0,
  avgAckDelta: { value: 0, isGood: true },
  topServices: [],
  cancellationReasons: [],
  zones: [],
  updatedAt: UPDATED_AT,
};
