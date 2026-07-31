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

  // PINNED SERVER-GUARANTEED BEHAVIOUR — do not remove. `ListTechnicianDeposits`
  // (`backend/db/queries/ledger.sql`, backend commit `dd65916`) now blanks `received_by_name` to an
  // empty string for BOTH a self-deposit (actor_user_id = technician_id) and a NULL-actor row, by id
  // comparison, server-side — the client no longer compares names at all (see
  // account.api.map.ts's `resolveReceiverName`).
  //
  // Would this fail if reverted? Yes — a version that rendered an empty `received_by_name` verbatim
  // (instead of narrowing it to `null`) would show a blank/empty "received by" line instead of
  // omitting it.
  it("renders no receiver when the backend blanks received_by_name", () => {
    const position = toCashPosition({
      recent_deposits: [
        {
          booking_id: "b1",
          amount: "500.00",
          deposited_at: "2026-07-31T09:00:00Z",
          received_by_name: "",
        },
      ],
    });
    expect(position.deposits[0]?.receivedByName).toBeNull();
  });
});

describe("resolveReceiverName", () => {
  // Would this fail if reverted? Yes — dropping the `!receivedByName` guard would call this
  // unconditionally and return "" instead of `null`, throwing off the "empty means no receiver"
  // contract callers rely on.
  it("returns null when the backend sent no receiver at all", () => {
    expect(resolveReceiverName(undefined)).toBeNull();
  });

  // PINNED SERVER-GUARANTEED BEHAVIOUR — do not remove. This is the exact value
  // `ListTechnicianDeposits` now sends for a self-deposit or a NULL-actor row (an empty string,
  // never `undefined`) — see that query's own comment. `!receivedByName` treats "" the same as
  // `undefined`, which is what makes the server-side suppression flow through unchanged.
  //
  // Would this fail if reverted? Yes — a version that checked `receivedByName === undefined`
  // instead of the falsy `!receivedByName` guard would let an empty string fall through to the
  // `return receivedByName` line and render as a blank name instead of no receiver at all.
  it("returns null when the backend sent an empty receiver name", () => {
    expect(resolveReceiverName("")).toBeNull();
  });

  // Would this fail if reverted? Yes — a version that suppressed unconditionally (ignoring what the
  // backend actually sent) would blank this real name too.
  it("passes a real receiver name through unchanged", () => {
    expect(resolveReceiverName("Ravi Kumar")).toBe("Ravi Kumar");
  });
});
