import { describe, expect, it } from "vitest";

import {
  addCustomerNoteMock,
  blockCustomerMock,
  fetchCustomerProfileMock,
  grantCreditMock,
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

describe("customers mock — mutations (§6.24)", () => {
  it("adds a note to the front of the thread and persists it through a refetch", async () => {
    await addCustomerNoteMock("CUST-4460", "Tester", "Called about a refund.");
    const profile = await fetchCustomerProfileMock("CUST-4460");
    expect(profile.notes[0]?.text).toBe("Called about a refund.");
    expect(profile.notes[0]?.author).toBe("Tester");
  });

  it("grants credit by increasing the wallet balance", async () => {
    const before = (await fetchCustomerProfileMock("CUST-4471")).walletBalancePaise;
    await grantCreditMock({
      customerId: "CUST-4471",
      amountPaise: 20_000,
      reasonCode: "goodwill",
      note: "",
    });
    const after = (await fetchCustomerProfileMock("CUST-4471")).walletBalancePaise;
    expect(after).toBe(before + 20_000);
  });

  it("blocks a customer — sets the status and adds the flag", async () => {
    await blockCustomerMock({ customerId: "CUST-4288", reasonCode: "fraud", note: "" });
    const profile = await fetchCustomerProfileMock("CUST-4288");
    expect(profile.status).toBe("blocked");
    expect(profile.flags).toContain("blocked");
  });
});
