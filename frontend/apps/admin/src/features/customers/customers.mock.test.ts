import { describe, expect, it } from "vitest";

import {
  blockCustomerMock,
  fetchCustomerProfileMock,
  fetchSubscriptionPlansMock,
  grantSubscriptionMock,
  revokeSubscriptionMock,
  searchCustomersMock,
} from "./customers.mock";

describe("customers mock — search (§6.23)", () => {
  it("matches by name, case-insensitively", async () => {
    const rows = await searchCustomersMock("ravi");
    expect(rows.some((row) => row.name === "Ravi Kumar")).toBe(true);
  });

  it("resolves a booking reference to that booking's customer", async () => {
    const rows = await searchCustomersMock("#B-8809");
    expect(rows.map((row) => row.name)).toContain("Meena Reddy");
  });

  it("returns MASKED phones in the list, never the full number (privacy)", async () => {
    const rows = await searchCustomersMock("ravi");
    const masked = rows[0]?.maskedPhone ?? "";
    expect(masked).toContain("•");
    expect(masked).not.toMatch(/\d{10}/);
  });

  it("runs no match on an empty query", async () => {
    expect(await searchCustomersMock("")).toHaveLength(0);
  });
});

describe("customers mock — block (§6.24)", () => {
  it("blocks a customer — sets the status, records the reason and adds the flag", async () => {
    await blockCustomerMock({
      customerId: "CUST-4288",
      reasonCode: "fraud_suspected",
      note: "",
      version: 0,
    });
    const profile = await fetchCustomerProfileMock("CUST-4288");
    expect(profile.status).toBe("blocked");
    expect(profile.flags).toContain("blocked");
    expect(profile.blockedReasonCode).toBe("fraud_suspected");
  });

  it("advances the version, so a second block against the stale one is detectably stale", async () => {
    const before = (await fetchCustomerProfileMock("CUST-4460")).version;
    await blockCustomerMock({
      customerId: "CUST-4460",
      reasonCode: "other",
      note: "",
      version: before,
    });
    const after = (await fetchCustomerProfileMock("CUST-4460")).version;
    expect(after).toBe(before + 1);
  });
});

describe("customers mock — the quiet subscription", () => {
  it("lists the plan catalogue", async () => {
    const plans = await fetchSubscriptionPlansMock();
    expect(plans.length).toBeGreaterThan(0);
    expect(plans.some((plan) => plan.name === "Hostel Partner")).toBe(true);
  });

  it("grants a plan to a customer with none, and it shows up on the profile", async () => {
    const plans = await fetchSubscriptionPlansMock();
    const plan = plans[0];
    if (!plan) throw new Error("expected at least one fixture plan");

    await grantSubscriptionMock({ customerId: "CUST-4460", planId: plan.id, note: "Test grant." });
    const profile = await fetchCustomerProfileMock("CUST-4460");
    expect(profile.subscription.hasSubscription).toBe(true);
    expect(profile.subscription.isCurrentlyActive).toBe(true);
    expect(profile.subscription.planName).toBe(plan.name);
  });

  it("refuses a second grant while one is already active — mirrors the server's 409", async () => {
    // CUST-4471 (Ravi Kumar) ships already subscribed in the fixture.
    const plans = await fetchSubscriptionPlansMock();
    const plan = plans[0];
    if (!plan) throw new Error("expected at least one fixture plan");
    await expect(
      grantSubscriptionMock({ customerId: "CUST-4471", planId: plan.id }),
    ).rejects.toThrow(/already has an active plan/);
  });

  it("revokes a plan, and the customer's card reads as unsubscribed afterwards", async () => {
    const before = await fetchCustomerProfileMock("CUST-4471");
    expect(before.subscription.hasSubscription).toBe(true);

    await revokeSubscriptionMock({
      customerId: "CUST-4471",
      note: "Deal concluded.",
      version: before.subscription.version ?? 0,
    });
    const after = await fetchCustomerProfileMock("CUST-4471");
    expect(after.subscription.hasSubscription).toBe(false);
    expect(after.subscription.isCurrentlyActive).toBe(false);
  });

  it("refuses revoking with a stale version", async () => {
    // CUST-4460 was granted a plan (version 0) by an earlier test in this file.
    const profile = await fetchCustomerProfileMock("CUST-4460");
    expect(profile.subscription.hasSubscription).toBe(true);
    await expect(
      revokeSubscriptionMock({ customerId: "CUST-4460", note: "Stale attempt.", version: 999 }),
    ).rejects.toThrow(/moved since it was read/);
  });
});
