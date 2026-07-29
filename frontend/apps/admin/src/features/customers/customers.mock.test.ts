import { describe, expect, it } from "vitest";

import { blockCustomerMock, fetchCustomerProfileMock, searchCustomersMock } from "./customers.mock";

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
