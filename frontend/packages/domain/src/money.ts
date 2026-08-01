// Money formatting — mirrors the backend's Money value object, which is always paise (int64).
// The app never does float arithmetic on money; it receives paise, formats for display, and sends
// rupee strings back (as the backend's money.FromRupees expects). Formatting uses Intl `en-IN`, so
// amounts group in the Indian lakh/crore style with the ₹ symbol (Hermes ships full Intl).

const inrFormatter = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** Format an amount in paise as a display string, e.g. 12500000 -> "₹1,25,000.00". */
export function formatPaise(paise: number): string {
  return inrFormatter.format(paise / 100);
}

/** Rupees as a number (for calculations that must not touch paise directly). */
export function paiseToRupees(paise: number): number {
  return paise / 100;
}

/** A rupee string the backend's money.FromRupees accepts, e.g. 59900 -> "599.00". */
export function paiseToRupeeString(paise: number): string {
  return (paise / 100).toFixed(2);
}

/**
 * Format a rupee STRING from the backend for display, e.g. "599.00" -> "₹599.00".
 *
 * Several contract fields carry money as an already-decimalised string rather than paise —
 * `PaymentResponse.amount`, `SummaryResponse.quoted_total`. Those strings have NO currency symbol and
 * no grouping, so rendering them verbatim shows a customer "599.00" and leaves them to guess the
 * currency. This routes them through the same Intl formatter as `formatPaise`, so every amount in the
 * product reads the same way regardless of which shape the server sent.
 *
 * An unparseable value is returned unchanged rather than shown as "NaN" — a wrong-looking number the
 * customer can still read beats a broken one they cannot.
 */
export function formatRupeeString(value: string): string {
  const rupees = Number(value);
  return Number.isFinite(rupees) ? inrFormatter.format(rupees) : value;
}

/** The full basis-points scale: 10000 bps = 100%. Mirrors the backend's own constant, never re-derived. */
const BASIS_POINTS_SCALE = 10000;

/**
 * Apply a basis-point discount to a paise amount, mirroring `internal/money.Money.Discount` on the
 * backend EXACTLY: `floor(list × (10000 − bps) / 10000)`. Both operands are non-negative by the time
 * the division runs, so JS's truncating integer division on a safe-integer product IS the floor the
 * rule needs — no separate rounding step, and (bps clamped to 0..10000 first) no way to produce a
 * negative amount.
 *
 * WHY THIS EXISTS ON THE FRONTEND TOO, not just the backend: the checkout screen must show a
 * member's discounted total — list price struck through — BEFORE the booking is created, which is
 * the one moment (`internal/booking`'s `Create`) the backend actually resolves and returns the real
 * number (`quoted_total_paise`/`list_total_paise` on the booking response). This is a PREVIEW of
 * that number, computed against the same list price and the customer's own current
 * `discount_bps` (`GET /me/subscription`) — provably identical to what `Create` will return for the
 * same inputs, verified against the backend's own worked rounding example in `money.test.ts`. Every
 * screen the app renders AFTER a booking exists (live tracking, history) uses the booking's own
 * authoritative `quoted_total_paise` — this function is never a substitute for that, only a
 * pre-commit estimate of it.
 */
export function applyDiscountBps(listPaise: number, discountBps: number): number {
  const clampedBps = Math.min(Math.max(discountBps, 0), BASIS_POINTS_SCALE);
  return Math.floor((listPaise * (BASIS_POINTS_SCALE - clampedBps)) / BASIS_POINTS_SCALE);
}
