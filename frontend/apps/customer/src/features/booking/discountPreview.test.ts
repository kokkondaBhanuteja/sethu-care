import { describe, expect, it } from "vitest";
import { applyDiscountBps } from "@sethu/domain";

// THE SHARED VECTOR. `applyDiscountBps` reimplements the backend's `internal/money.Money.Discount`
// in TypeScript, because the checkout screen must preview a member's discounted total before a
// booking exists — no quote endpoint returns it any earlier (see `@sethu/domain`'s CLAUDE.md and
// `ConfirmScreen.tsx` for why the duplication exists at all, and why a quote endpoint is the real
// fix, tracked there as a follow-up rather than an accident).
//
// A Go module and a Vite/vitest package share no build step, so this is a DUPLICATED table, not a
// single fixture file both sides read — the alternative this codebase accepted when one was
// impractical. The comment on each copy names the other on purpose:
//
// EDIT THIS TABLE ⇒ EDIT THE MATCHING ONE IN
// backend/internal/money/money_test.go's TestDiscountMatchesFrontendPreview, SAME PR.
//
// Same inputs, same expected paise, asserted independently on both sides — a rounding disagreement
// between the two now fails a test on whichever side introduced it, instead of reaching a customer
// as "quoted ₹539.10, charged ₹540".
const DISCOUNT_VECTORS: { name: string; listPaise: number; bps: number; wantPaise: number }[] = [
  { name: "divides evenly: 10% off ₹599.00", listPaise: 59_900, bps: 1000, wantPaise: 53_910 },
  // 33333 × 8500 = 283,330,500; ÷ 10000 = 28333.05 — the fractional remainder must be dropped, not
  // rounded up to 28334. This is the case that actually distinguishes floor from round-to-nearest.
  {
    name: "floors toward the customer: 15% off ₹333.33",
    listPaise: 33_333,
    bps: 1500,
    wantPaise: 28_333,
  },
  { name: "0 bps is full list price", listPaise: 59_900, bps: 0, wantPaise: 59_900 },
  {
    name: "10000 bps (100%) is free, clamped to exactly zero",
    listPaise: 59_900,
    bps: 10000,
    wantPaise: 0,
  },
  // Large, not to probe Go's int64 overflow guard (a JS `number` has no equivalent and would lose
  // precision long before int64 does — see this function's own doc comment) but to prove a
  // realistically-large amount still divides exactly on both sides: 900,000,000,000 × 9999 =
  // 8,999,100,000,000,000, safely under Number.MAX_SAFE_INTEGER (2^53 − 1 ≈ 9.007e15), so the
  // division below loses no precision on the JS side either.
  {
    name: "a large value, exact on both sides of the language boundary",
    listPaise: 900_000_000_000,
    bps: 1,
    wantPaise: 899_910_000_000,
  },
];

describe("applyDiscountBps", () => {
  it.each(DISCOUNT_VECTORS)("$name", ({ listPaise, bps, wantPaise }) => {
    expect(applyDiscountBps(listPaise, bps)).toBe(wantPaise);
  });

  // Frontend-only robustness, NOT part of the shared vector (the backend rejects an out-of-range
  // bps with ErrInvalidAmount rather than clamping — see money.go — so there is no matching Go case
  // to mirror here). Defensive: this bps should never actually arrive from the server, but a clamp
  // here means a malformed value can never produce a negative total or one above list price.
  it("clamps an out-of-range bps rather than producing a negative or inflated total", () => {
    expect(applyDiscountBps(59900, 15000)).toBe(0);
    expect(applyDiscountBps(59900, -500)).toBe(59900);
  });
});
