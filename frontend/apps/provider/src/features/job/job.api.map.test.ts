import { describe, expect, it } from "vitest";
import { formatPaise } from "@sethu/domain";

import { toJobFromBooking, toJobFromLink } from "./job.api.map";

// Both mappers get the SAME rule test: allowedActions is a straight pass-through of the server's
// `allowed_actions`, never a client-side computation from `state`. A regression that started
// deriving buttons from `state` instead (e.g. "ASSIGNED implies DEPART") would still make the
// second test below pass by accident unless the first test's fixture also carries a state that
// would tempt such a table — ASSIGNED is exactly that state, which is why it's used here rather
// than something less suggestive.

describe("toJobFromLink", () => {
  it("offers only the actions the server allows", () => {
    const job = toJobFromLink({ booking_id: "b1", state: "ASSIGNED", allowed_actions: ["DEPART"] });
    expect(job?.allowedActions).toEqual(["DEPART"]);
  });

  it("offers no actions when the server sends none", () => {
    const job = toJobFromLink({ booking_id: "b1", state: "COMPLETED" });
    expect(job?.allowedActions).toEqual([]);
  });

  it("drops a job with no booking_id — nothing for the technician to open", () => {
    expect(toJobFromLink({ state: "ASSIGNED", allowed_actions: ["DEPART"] })).toBeNull();
  });

  it("drops a job whose state this client's vocabulary does not recognise", () => {
    expect(toJobFromLink({ booking_id: "b1", state: "NOT_A_REAL_STATE" })).toBeNull();
  });

  it("maps the customer contact and split address this shape actually carries", () => {
    const job = toJobFromLink({
      booking_id: "b1",
      state: "ASSIGNED",
      customer_name: "Ravi Kumar",
      customer_phone: "+919876543210",
      line1: "14 Residency Rd",
      city: "Bengaluru",
      pincode: "560025",
      quoted_total: "599.00",
      allowed_actions: ["DEPART", "ESCALATE"],
    });

    expect(job).toEqual({
      bookingId: "b1",
      state: "ASSIGNED",
      serviceName: "",
      customerName: "Ravi Kumar",
      customerPhone: "+919876543210",
      address: "14 Residency Rd, Bengaluru, 560025",
      quotedTotal: "599.00",
      allowedActions: ["DEPART", "ESCALATE"],
    });
  });
});

describe("toJobFromBooking", () => {
  it("offers only the actions the server allows", () => {
    const job = toJobFromBooking({
      booking_id: "b1",
      state: "ASSIGNED",
      allowed_actions: ["DEPART"],
    });
    expect(job?.allowedActions).toEqual(["DEPART"]);
  });

  it("offers no actions when the server sends none", () => {
    const job = toJobFromBooking({ booking_id: "b1", state: "COMPLETED" });
    expect(job?.allowedActions).toEqual([]);
  });

  it("drops a job with no booking_id", () => {
    expect(toJobFromBooking({ state: "ASSIGNED", allowed_actions: ["DEPART"] })).toBeNull();
  });

  it("drops a job whose state this client's vocabulary does not recognise", () => {
    expect(toJobFromBooking({ booking_id: "b1", state: "NOT_A_REAL_STATE" })).toBeNull();
  });

  // THE REAL BACKEND GAP. GET /bookings/{id} never sends customer_name/customer_phone for any
  // caller — see this function's own comment, backed by internal/booking/detail.go. A mapper that
  // invented a value here (e.g. falling back to some other field) would be a guess this endpoint
  // gives no basis for making; this pins that the session view model is honest about not having it,
  // rather than silently passing through `undefined` and leaving a screen to render "undefined".
  it("never invents a customer name or phone this endpoint does not send", () => {
    const job = toJobFromBooking({ booking_id: "b1", state: "ASSIGNED" });
    expect(job?.customerName).toBe("");
    expect(job?.customerPhone).toBe("");
  });

  it("joins the single already-formed address line this shape sends, rather than re-splitting it", () => {
    const job = toJobFromBooking({
      booking_id: "b1",
      state: "ASSIGNED",
      address: "14 Residency Rd, Bengaluru, 560025",
    });
    expect(job?.address).toBe("14 Residency Rd, Bengaluru, 560025");
  });

  // quoted_total_paise is PAISE, not a formatted string — formatPaise, never a bare String(...).
  it("formats quoted_total_paise for display rather than passing paise through raw", () => {
    const job = toJobFromBooking({
      booking_id: "b1",
      state: "ASSIGNED",
      quoted_total_paise: 59900,
    });
    expect(job?.quotedTotal).toBe(formatPaise(59900));
    expect(job?.quotedTotal).not.toBe("59900");
  });

  it("leaves quotedTotal empty rather than showing ₹0.00 when the server sends no amount at all", () => {
    const job = toJobFromBooking({ booking_id: "b1", state: "ASSIGNED" });
    expect(job?.quotedTotal).toBe("");
  });
});
