// Shapes for the Analytics Summary (spec §6.28). Normative until the `/ops/analytics/summary`
// endpoint in docs/admin-api-contract.md ("MISSING — v1.1") lands; the doc defers to this file.
//
// This screen answers "how are we doing?", never "why?" — so the contract is deliberately narrow:
// a fixed metric set, three breakdowns, and no cross-filtering. Anything more belongs on desktop.

/** The only three windows the summary offers — no custom ranges on a phone-sized screen (§6.28). */
export const ANALYTICS_PERIODS = {
  today: "today",
  week: "week",
  month: "month",
} as const;

export type AnalyticsPeriod = (typeof ANALYTICS_PERIODS)[keyof typeof ANALYTICS_PERIODS];

/** Narrows a raw value (a URL param, a stored preference) to a period, falling back to Today. */
export function toAnalyticsPeriod(value: string | null | undefined): AnalyticsPeriod {
  return (Object.values(ANALYTICS_PERIODS) as readonly string[]).includes(value ?? "")
    ? (value as AnalyticsPeriod)
    : ANALYTICS_PERIODS.today;
}

/**
 * A metric's movement against the previous comparable window. `isGood` — not the sign — decides the
 * colour, because up is not reliably good: a rising cancellation rate or assignment time is bad
 * news (spec §6.5/§6.28). `value` is signed and carries the metric's own unit (a fraction for
 * rates, milliseconds for durations, a bare count otherwise); the view formats it.
 */
export interface MetricDelta {
  readonly value: number;
  readonly isGood: boolean;
}

/** A "TOP SERVICES" bar row — a service name (server content, rendered as-is) and its job count. */
export interface ServiceVolume {
  readonly service: string;
  readonly count: number;
}

/**
 * A "CANCELLATION REASONS" row. The server sends the reason CODE, never prose — it is the same
 * vocabulary the cancel flow writes (`adminBookingActions:cancel.reason.*`), so the analytics
 * screen shows an operator the exact words they picked, in whichever of the three locales they
 * read. A cancellation recorded outside the rescue flow arrives as `unspecified`.
 */
export interface CancellationReason {
  readonly reasonCode: string;
  readonly count: number;
}

/** The health dot beside a zone — good (●), watch (▲), risk (▲ red). Set by the server, not the UI. */
export const ZONE_HEALTH = {
  good: "good",
  watch: "watch",
  risk: "risk",
} as const;

export type ZoneHealth = (typeof ZONE_HEALTH)[keyof typeof ZONE_HEALTH];

/** A "ZONE PERFORMANCE" row — zone name (server content), its job count, completion and health. */
export interface ZonePerformance {
  readonly zone: string;
  readonly jobs: number;
  /** 0..1, rendered through formatPercent. */
  readonly completionRate: number;
  readonly health: ZoneHealth;
}

/**
 * The whole summary for one period. Every metric ships its figure and a delta; the three breakdowns
 * ship their rows. Metrics can fail independently server-side — a null figure renders the "no
 * value" dash rather than blanking the screen (spec §6.28 Partial state).
 */
export interface AnalyticsSummary {
  readonly bookings: number;
  readonly bookingsDelta: MetricDelta;
  /** Oldest → newest, for the Bookings sparkline. */
  readonly bookingsSparkline: readonly number[];
  readonly revenuePaise: number;
  readonly revenueDelta: MetricDelta;
  /** 0..1. */
  readonly completionRate: number;
  readonly completionDelta: MetricDelta;
  /** Mean SEARCHING → ASSIGNED, in ms — measures the automation (Booking-Workflow D3). */
  readonly avgAssignMs: number;
  readonly avgAssignDelta: MetricDelta;
  readonly activeProviders: number;
  readonly activeProvidersDelta: MetricDelta;
  /** 0..1. */
  readonly cancellationRate: number;
  readonly cancellationDelta: MetricDelta;
  /** 0..5. */
  readonly avgRating: number;
  readonly avgRatingDelta: MetricDelta;
  /** The OTP-trust guard metric (§1.7): completions an admin verified by hand. */
  readonly adminVerifiedCompletions: number;
  readonly adminVerifiedDelta: MetricDelta;
  readonly escalations: number;
  readonly escalationsDelta: MetricDelta;
  /** Mean time from a critical alert surfacing to acknowledgement, in ms. */
  readonly avgAckMs: number;
  readonly avgAckDelta: MetricDelta;
  readonly topServices: readonly ServiceVolume[];
  readonly cancellationReasons: readonly CancellationReason[];
  readonly zones: readonly ZonePerformance[];
  readonly updatedAt: string;
}
