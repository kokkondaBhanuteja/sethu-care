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
