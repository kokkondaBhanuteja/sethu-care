import { describe, expect, it } from "vitest";

import { checkoutIdempotencyKey } from "./cart.api";
import { toOrderPayment, toOrderPlaced } from "./cart.api.map";
import type { CartLine } from "./cart.types";

const WASHER: CartLine = {
  productId: "prod-washer",
  brand: "Whirlpool",
  model: "FreshCare 7kg",
  imageUrl: null,
  unitPricePaise: 2599900,
  quantity: 1,
};

const FRIDGE: CartLine = {
  productId: "prod-fridge",
  brand: "LG",
  model: "InverterCool 260L",
  imageUrl: null,
  unitPricePaise: 3199900,
  quantity: 2,
};

const HOME_ADDRESS = "ad-home";
const OFFICE_ADDRESS = "ad-office";

// checkoutIdempotencyKey is what makes a retried checkout (C2 review, IMPORTANT 1) return the
// ORIGINAL order instead of buying twice — see cart.api.ts's own doc. FAILS AGAINST UNIMPLEMENTED
// CODE: before this export existed, submitCheckout sent no Idempotency-Key header at all.
describe("checkoutIdempotencyKey", () => {
  it("is stable for the exact same cart across repeated calls — a retry must reproduce it", () => {
    expect(checkoutIdempotencyKey([WASHER, FRIDGE], HOME_ADDRESS)).toBe(
      checkoutIdempotencyKey([WASHER, FRIDGE], HOME_ADDRESS),
    );
  });

  it("does not depend on line ORDER — the same cart reloaded from storage in a different order", () => {
    expect(checkoutIdempotencyKey([WASHER, FRIDGE], HOME_ADDRESS)).toBe(
      checkoutIdempotencyKey([FRIDGE, WASHER], HOME_ADDRESS),
    );
  });

  it("changes when the quantity changes — that is a genuinely different purchase", () => {
    const changedQuantity: CartLine = { ...WASHER, quantity: 2 };
    expect(checkoutIdempotencyKey([WASHER], HOME_ADDRESS)).not.toBe(
      checkoutIdempotencyKey([changedQuantity], HOME_ADDRESS),
    );
  });

  it("changes when a line is added or removed", () => {
    expect(checkoutIdempotencyKey([WASHER], HOME_ADDRESS)).not.toBe(
      checkoutIdempotencyKey([WASHER, FRIDGE], HOME_ADDRESS),
    );
  });

  // The delivery address is part of WHAT IS BEING BOUGHT, not a detail beside it — see cart.api.ts's
  // own doc. Without this, a customer who corrects their address after an ambiguous failure and taps
  // Checkout again gets the ORIGINAL order replayed back, and the appliance is delivered to the
  // address they just corrected away from, silently.
  it("changes when the delivery address changes — the same cart to a different door is a different purchase", () => {
    expect(checkoutIdempotencyKey([WASHER, FRIDGE], HOME_ADDRESS)).not.toBe(
      checkoutIdempotencyKey([WASHER, FRIDGE], OFFICE_ADDRESS),
    );
  });
});

// toOrderPayment/toOrderPlaced: the collapse-to-null cases, same discipline
// queries/subscription.api.test.ts pins for mapMembership.
describe("toOrderPayment", () => {
  it("maps a response with no reference to null — checkout always opens a collection, but the mapper does not assume it", () => {
    expect(toOrderPayment(undefined)).toBeNull();
    expect(toOrderPayment({})).toBeNull();
  });

  it("derives isPaid from status === CAPTURED, the same string PaymentScreen checks for a booking", () => {
    expect(toOrderPayment({ reference: "SP1", status: "CAPTURED" })?.isPaid).toBe(true);
    expect(toOrderPayment({ reference: "SP1", status: "PENDING" })?.isPaid).toBe(false);
  });
});

describe("toOrderPlaced", () => {
  it("maps a response with no id to null", () => {
    expect(toOrderPlaced({})).toBeNull();
  });

  // C2 review minor: an unparseable/missing status must default to PENDING (poll), not silently
  // become a terminal status that would stop OrderPaymentScreen's polling on a response the
  // backend never actually sent.
  it("defaults an unparseable status to PENDING", () => {
    expect(toOrderPlaced({ id: "order-1", status: "SOMETHING_NEW" })?.status).toBe("PENDING");
    expect(toOrderPlaced({ id: "order-1" })?.status).toBe("PENDING");
  });

  it("passes through a real status", () => {
    expect(toOrderPlaced({ id: "order-1", status: "PAID" })?.status).toBe("PAID");
  });
});
