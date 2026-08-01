// The product-order lifecycle (slice C2 — the appliance store's cart, checkout, and payment; see
// docs/superpowers/specs/2026-08-01-appliance-store-design.md). Mirrors
// backend/internal/order's `Status` enum verbatim — the same "pure leaf, no api-client import"
// rule booking.ts follows, and for the same reason: a client must never compare against a raw
// string literal for a backend vocabulary.

export const ORDER_STATUSES = ["PENDING", "PAID", "REFUNDED", "CANCELLED"] as const;

export type OrderStatus = (typeof ORDER_STATUSES)[number];

/**
 * Statuses from which nothing further will happen to the order's PAYMENT.
 *
 * PENDING is the only NON-terminal status. PAID, REFUNDED and CANCELLED are all "stop polling" —
 * whether the money landed (PAID) or the purchase unwound (REFUNDED/CANCELLED), there is nothing
 * left to wait for. This is what apps/customer/src/features/cart/OrderPaymentScreen.tsx's poll
 * predicate checks instead of only the payment's own `isPaid`, so a refunded or cancelled order
 * does not poll forever.
 */
const TERMINAL_ORDER_STATUSES: ReadonlySet<OrderStatus> = new Set([
  "PAID",
  "REFUNDED",
  "CANCELLED",
]);

export function isTerminalOrderStatus(status: OrderStatus): boolean {
  return TERMINAL_ORDER_STATUSES.has(status);
}

/**
 * Narrow a value off the wire into an OrderStatus.
 *
 * huma runs with FieldsOptionalByDefault = true, so OrderResponse.status is optional on the wire
 * even though the backend always sets it. Returns null rather than guessing a default — the same
 * discipline parseBookingState (booking.ts) applies.
 */
export function parseOrderStatus(value: string | undefined | null): OrderStatus | null {
  if (!value) return null;
  return (ORDER_STATUSES as readonly string[]).includes(value) ? (value as OrderStatus) : null;
}
