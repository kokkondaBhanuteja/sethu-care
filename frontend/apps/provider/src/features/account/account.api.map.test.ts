import { describe, expect, it } from "vitest";

import { resolveReceiverName, toCashPosition } from "./account.api.map";

describe("toCashPosition", () => {
  // THE SLICE 1 BUG THIS EXISTS TO PREVENT. paiseToRupeeString is the SEND format ("599.00", no
  // symbol); it was used for DISPLAY on four screens and no gate caught it. These money strings
  // arrive pre-formatted from the server and go through formatRupeeString for display.
  //
  // Would this fail if reverted? Yes — rendering the raw strings (or paiseToRupeeString's output)
  // verbatim contains no "₹", so this fails the moment the formatter is dropped.
  it("formats every money field with the rupee symbol", () => {
    const position = toCashPosition({
      collected: "1200.00",
      deposited: "800.00",
      outstanding: "400.00",
    });
    expect(position.outstandingLabel).toContain("₹");
    expect(position.collectedLabel).toContain("₹");
    expect(position.depositedLabel).toContain("₹");
  });

  // Would this fail if reverted? Yes — a version that rendered an absent field as "" instead of
  // defaulting to "0" would produce a label with no digit in it at all.
  it("treats absent money fields as zero rather than blank", () => {
    const position = toCashPosition({});
    expect(position.outstandingLabel).toContain("0");
  });

  // A clearing with no timestamp proves nothing, which is the entire point of the log.
  // Would this fail if reverted? Yes — dropping the `!raw.deposited_at` guard would let this row
  // through with an empty depositedAt instead of vanishing.
  it("drops a deposit with no timestamp", () => {
    const position = toCashPosition({
      recent_deposits: [{ booking_id: "b1", amount: "500.00" }],
    });
    expect(position.deposits).toHaveLength(0);
  });

  // Would this fail if reverted? Yes — dropping the `!raw.booking_id` guard would let this row
  // through with no stable identity for its list key.
  it("drops a deposit with no booking id", () => {
    const position = toCashPosition({
      recent_deposits: [{ amount: "500.00", deposited_at: "2026-07-31T09:00:00Z" }],
    });
    expect(position.deposits).toHaveLength(0);
  });

  // Would this fail if reverted? Yes — a version that returned the raw wire strings would fail
  // both the "Ravi" and the "₹" assertions.
  it("maps a complete deposit", () => {
    const position = toCashPosition({
      recent_deposits: [
        {
          booking_id: "b1",
          amount: "500.00",
          deposited_at: "2026-07-31T09:00:00Z",
          received_by_name: "Ravi",
        },
      ],
    });
    expect(position.deposits[0]?.receivedByName).toBe("Ravi");
    expect(position.deposits[0]?.amountLabel).toContain("₹");
  });

  // THE SELF-DEPOSIT BUG THIS SUPPRESSION EXISTS TO PREVENT. A self-deposit sets the acting party
  // to the technician, so the backend can honestly return the technician as the receiver of their
  // own deposit — nonsense in a log whose question is "who has my money now".
  //
  // Would this fail if reverted? Yes — removing the `technicianName` comparison (or not passing it
  // through from toCashDeposit) leaves "Priya Reddy" un-suppressed, and this assertion fails.
  it("suppresses the receiver name when the technician deposited it themselves", () => {
    const position = toCashPosition(
      {
        recent_deposits: [
          {
            booking_id: "b1",
            amount: "500.00",
            deposited_at: "2026-07-31T09:00:00Z",
            received_by_name: "Priya Reddy",
          },
        ],
      },
      "Priya Reddy",
    );
    expect(position.deposits[0]?.receivedByName).toBeNull();
  });

  // Would this fail if reverted? Yes — a version that suppressed unconditionally (ignoring who the
  // receiver actually was) would also blank this genuinely-different name.
  it("keeps a receiver name that differs from the technician's own", () => {
    const position = toCashPosition(
      {
        recent_deposits: [
          {
            booking_id: "b1",
            amount: "500.00",
            deposited_at: "2026-07-31T09:00:00Z",
            received_by_name: "Ravi Kumar",
          },
        ],
      },
      "Priya Reddy",
    );
    expect(position.deposits[0]?.receivedByName).toBe("Ravi Kumar");
  });
});

describe("resolveReceiverName", () => {
  // Would this fail if reverted? Yes — without the equality check this returns "Priya Reddy"
  // unconditionally.
  it("suppresses an exact match", () => {
    expect(resolveReceiverName("Priya Reddy", "Priya Reddy")).toBeNull();
  });

  // Names arrive from two independent reads (the deposit row, the session); trailing/leading
  // whitespace differing between them must not defeat a genuine self-deposit match.
  // Would this fail if reverted? Yes — a non-trimmed `===` would treat these as different strings.
  it("suppresses a match that only differs by surrounding whitespace", () => {
    expect(resolveReceiverName(" Priya Reddy ", "Priya Reddy")).toBeNull();
  });

  // Would this fail if reverted? Yes — an unconditional-suppress bug would also blank this.
  it("keeps a name that genuinely differs", () => {
    expect(resolveReceiverName("Ravi Kumar", "Priya Reddy")).toBe("Ravi Kumar");
  });

  // No technician name to compare against (e.g. a caller outside a session context) must not
  // suppress anything — the backend's answer is passed through unchanged.
  // Would this fail if reverted? Yes — treating `null`/`undefined` as "matches everything" would
  // suppress every receiver name, not just self-deposits.
  it("passes the name through unchanged when there is no technician name to compare", () => {
    expect(resolveReceiverName("Ravi Kumar", null)).toBe("Ravi Kumar");
    expect(resolveReceiverName("Ravi Kumar", undefined)).toBe("Ravi Kumar");
  });

  // Would this fail if reverted? Yes — dropping the `!receivedByName` guard would call `.trim()`
  // on `undefined` and throw, rather than returning null for "no receiver at all".
  it("returns null when the backend sent no receiver at all", () => {
    expect(resolveReceiverName(undefined, "Priya Reddy")).toBeNull();
  });
});
