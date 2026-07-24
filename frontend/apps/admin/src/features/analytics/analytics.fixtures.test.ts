import { describe, expect, it } from "vitest";

import { ANALYTICS_SUMMARIES, EMPTY_SUMMARY } from "./analytics.fixtures";
import { ANALYTICS_PERIODS } from "./analytics.types";

describe("analytics fixtures", () => {
  it("Today carries the §6.28 sketch figures verbatim", () => {
    const today = ANALYTICS_SUMMARIES[ANALYTICS_PERIODS.today];
    expect(today.bookings).toBe(142);
    expect(today.completionRate).toBeCloseTo(0.942);
    expect(today.activeProviders).toBe(18);
    expect(today.avgAssignMs).toBe(192_000);
    expect(today.cancellationRate).toBeCloseTo(0.041);
  });

  it("scales up across the three windows, so switching period shows real change", () => {
    const { today, week, month } = ANALYTICS_PERIODS;
    expect(ANALYTICS_SUMMARIES[week].bookings).toBeGreaterThan(ANALYTICS_SUMMARIES[today].bookings);
    expect(ANALYTICS_SUMMARIES[month].bookings).toBeGreaterThan(ANALYTICS_SUMMARIES[week].bookings);
  });

  it("ranks top services descending in every period, so the bars never mislead", () => {
    for (const period of Object.values(ANALYTICS_PERIODS)) {
      const counts = ANALYTICS_SUMMARIES[period].topServices.map((service) => service.count);
      expect(counts.length).toBeGreaterThan(0);
      expect(counts).toEqual([...counts].sort((first, second) => second - first));
    }
  });

  it("the empty summary zeroes every figure and drops every breakdown (§6.28 Empty state)", () => {
    expect(EMPTY_SUMMARY.bookings).toBe(0);
    expect(EMPTY_SUMMARY.bookingsSparkline).toHaveLength(0);
    expect(EMPTY_SUMMARY.topServices).toHaveLength(0);
    expect(EMPTY_SUMMARY.cancellationReasons).toHaveLength(0);
    expect(EMPTY_SUMMARY.zones).toHaveLength(0);
  });
});
