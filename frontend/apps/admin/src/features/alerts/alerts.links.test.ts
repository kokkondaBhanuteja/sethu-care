import { describe, expect, it } from "vitest";

import { ROUTES } from "../../routes/routes.constants";
import { assignRouteFor, recordRouteFor, routeForRecord } from "./alerts.links";
import { ALERT_SUBJECT_KINDS } from "./alerts.types";

// The rule these tests exist to keep: an alert never offers a door that opens onto nothing. This
// console has a booking detail screen and a provider detail screen; it has NO order detail screen,
// so an ORDER subject must resolve to no route at all rather than to an invented path.

describe("routeForRecord", () => {
  it("opens a booking on its detail screen", () => {
    expect(routeForRecord(ALERT_SUBJECT_KINDS.booking, "B-8823")).toBe(
      ROUTES.bookingDetail("B-8823"),
    );
  });

  it("opens a provider on its detail screen", () => {
    expect(routeForRecord(ALERT_SUBJECT_KINDS.provider, "PRV-334")).toBe(
      ROUTES.providerDetail("PRV-334"),
    );
  });

  it("gives an order NO route — this console has no order detail screen", () => {
    expect(routeForRecord(ALERT_SUBJECT_KINDS.order, "O-9001AC22")).toBeNull();
  });
});

describe("recordRouteFor", () => {
  it("is null without a subject", () => {
    expect(recordRouteFor(null)).toBeNull();
  });

  it("is null for an order subject, so every Open control stays absent or disabled", () => {
    expect(
      recordRouteFor({
        kind: ALERT_SUBJECT_KINDS.order,
        id: "O-9001AC22",
        reference: "#O-9001AC22",
      }),
    ).toBeNull();
  });
});

describe("assignRouteFor", () => {
  it("offers the rescue-only assign screen for a booking", () => {
    expect(
      assignRouteFor({ kind: ALERT_SUBJECT_KINDS.booking, id: "B-8823", reference: "#B-8823" }),
    ).toBe(ROUTES.bookingAssign("B-8823"));
  });

  it("offers nothing for an order — assigning a provider is not the fix for a missing booking", () => {
    expect(
      assignRouteFor({
        kind: ALERT_SUBJECT_KINDS.order,
        id: "O-9001AC22",
        reference: "#O-9001AC22",
      }),
    ).toBeNull();
  });
});
