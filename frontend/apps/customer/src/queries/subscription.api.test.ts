import { describe, expect, it } from "vitest";

import { mapMembership } from "./subscription.api";

// mapMembership is the one place the wire shape's four independent optional fields collapse into
// the single `Membership | null` every screen renders from. FAILS AGAINST UNIMPLEMENTED CODE: before
// this file existed there was no `mapMembership` export at all, so every case below is a compile
// error, not just a wrong answer, until the mapper exists.
describe("mapMembership", () => {
  // THE case this whole feature depends on getting right: a non-member's response must map to
  // `null`, not to a Membership object with empty-string/zero fields. A truthy "empty" object would
  // be exactly the kind of leak this feature exists to prevent — a MembershipCard checking
  // `membership` truthiness would render a blank card instead of nothing.
  it("maps a non-member's response to null", () => {
    expect(mapMembership({ has_subscription: false })).toBeNull();
  });

  // The field can also simply be absent (huma's FieldsOptionalByDefault) rather than explicitly
  // `false` — both must mean the same thing.
  it("maps a response with has_subscription absent to null", () => {
    expect(mapMembership({})).toBeNull();
  });

  it("maps an active member's response to a Membership", () => {
    const membership = mapMembership({
      has_subscription: true,
      plan_name: "Landlord Partner",
      discount_bps: 2000,
      valid_until: "2027-03-31T18:30:00.000Z",
    });

    expect(membership).toEqual({
      planName: "Landlord Partner",
      discountBps: 2000,
      validUntil: new Date("2027-03-31T18:30:00.000Z"),
    });
  });

  // `has_subscription: true` with a field the server should always send alongside it missing
  // (defensive — a malformed or partial payload) must still fail closed to null, never a
  // Membership with a blank plan name or a NaN discount rendered as "NaN% off".
  it("fails closed to null when has_subscription is true but plan_name is missing", () => {
    expect(
      mapMembership({
        has_subscription: true,
        discount_bps: 1000,
        valid_until: "2027-01-01T00:00:00Z",
      }),
    ).toBeNull();
  });

  it("fails closed to null when valid_until is unparseable", () => {
    expect(
      mapMembership({
        has_subscription: true,
        plan_name: "Hostel Partner",
        discount_bps: 1000,
        valid_until: "not-a-date",
      }),
    ).toBeNull();
  });

  // discount_bps absent on an otherwise-valid membership defaults to 0 rather than throwing or
  // becoming NaN — a defensive floor, not a shape this endpoint should ever actually send.
  it("defaults discountBps to 0 when absent on an otherwise-valid membership", () => {
    const membership = mapMembership({
      has_subscription: true,
      plan_name: "Hostel Partner",
      valid_until: "2027-01-01T00:00:00Z",
    });

    expect(membership?.discountBps).toBe(0);
  });
});
