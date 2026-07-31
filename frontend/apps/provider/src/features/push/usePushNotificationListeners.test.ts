import { describe, expect, it } from "vitest";

import { readBookingId } from "./usePushNotificationListeners";

describe("readBookingId", () => {
  it("reads a valid booking_id off the payload", () => {
    expect(readBookingId({ booking_id: "bk-123" })).toBe("bk-123");
  });

  // The failure this guards against: a malformed payload silently navigating to
  // PROVIDER_ROUTES.job(undefined) — "/jobs/undefined" — instead of doing nothing. A tapped
  // notification with no usable booking id must fail closed.
  it("returns null when booking_id is missing", () => {
    expect(readBookingId({})).toBeNull();
  });

  it("returns null when booking_id is an empty string", () => {
    expect(readBookingId({ booking_id: "" })).toBeNull();
  });

  it("returns null when booking_id is not a string", () => {
    expect(readBookingId({ booking_id: 12345 })).toBeNull();
  });

  it("returns null when the payload is not an object", () => {
    expect(readBookingId("bk-123")).toBeNull();
    expect(readBookingId(null)).toBeNull();
    expect(readBookingId(undefined)).toBeNull();
  });
});
