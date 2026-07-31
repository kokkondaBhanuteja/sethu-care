import { describe, expect, it } from "vitest";

import type { TodayJob } from "./today.types";
import { splitJobs, toTodayJob } from "./today.api.map";

// Builds a COMPLETE TodayJob, every field filled, so splitJobs's tests exercise the real type
// rather than an `as never` cast standing in for one. A cast would silence the compiler on exactly
// the fields this test is supposed to be honest about (id and isCompleted) and turn "every field
// required" into a rule the test itself does not follow.
function buildTodayJob(
  overrides: Partial<TodayJob> & Pick<TodayJob, "id" | "isCompleted">,
): TodayJob {
  return {
    state: "ASSIGNED",
    serviceName: "AC service",
    addressLine: "12 MG Road",
    customerName: "Test Customer",
    scheduledLabel: "9:00 AM",
    ...overrides,
  };
}

describe("toTodayJob", () => {
  // Every generated field is optional. A row we cannot identify is a row the technician cannot
  // open, and it reads as broken rather than absent.
  //
  // The wire field is `booking_id`, not `id` — see JobResponse in
  // packages/api-client/src/generated/types.gen.ts. Using the real field name is the point of this
  // test: a stray `id` in the fixture would make it pass regardless of whether the guard reads the
  // right property.
  it("drops a job with no booking_id", () => {
    expect(toTodayJob({ state: "ASSIGNED", service_name: "AC service" })).toBeNull();
  });

  it("drops a job with an unrecognised state", () => {
    expect(toTodayJob({ booking_id: "b1", state: "NOT_A_STATE" })).toBeNull();
  });

  it("marks a completed job", () => {
    const job = toTodayJob({ booking_id: "b1", state: "COMPLETED", service_name: "AC service" });
    expect(job?.isCompleted).toBe(true);
  });

  it("maps a complete job response", () => {
    const job = toTodayJob({
      booking_id: "b1",
      state: "EN_ROUTE",
      service_name: "AC service",
      customer_name: "Ramesh Kumar",
      line1: "Flat 12",
      city: "Hyderabad",
      pincode: "500081",
      scheduled_for: "2026-07-31T09:30:00.000Z",
    });

    expect(job).toEqual({
      id: "b1",
      state: "EN_ROUTE",
      serviceName: "AC service",
      addressLine: "Flat 12, Hyderabad, 500081",
      customerName: "Ramesh Kumar",
      // Formatted with a locale-neutral Intl.DateTimeFormat, so this only asserts a non-empty label
      // rather than a specific string that would break under a different test-runner timezone.
      scheduledLabel: expect.any(String),
      isCompleted: false,
    });
  });

  it("drops address parts that are absent rather than rendering a stray separator", () => {
    const job = toTodayJob({ booking_id: "b1", state: "ASSIGNED", city: "Hyderabad" });
    expect(job?.addressLine).toBe("Hyderabad");
  });
});

describe("splitJobs", () => {
  // Completed work sits below active work and never above it: a technician glancing at the screen
  // mid-shift must see what is live first.
  it("separates active from completed, preserving order within each group", () => {
    const result = splitJobs([
      buildTodayJob({ id: "a", isCompleted: false }),
      buildTodayJob({ id: "b", isCompleted: true }),
      buildTodayJob({ id: "c", isCompleted: false }),
    ]);
    expect(result.active.map((job) => job.id)).toEqual(["a", "c"]);
    expect(result.completed.map((job) => job.id)).toEqual(["b"]);
  });

  it("returns empty groups for an empty list", () => {
    expect(splitJobs([])).toEqual({ active: [], completed: [] });
  });
});
