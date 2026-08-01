import { checkout, getOrder } from "@sethu/api-client";

import { toOrderPlaced } from "./cart.api.map";
import type { CartLine, OrderPlaced } from "./cart.types";

// THE ONLY DATA BOUNDARY for this feature — same rule ../store/store.api.ts follows (this app has
// no mock transport, see apps/customer/CLAUDE.md).

/**
 * A deterministic Idempotency-Key derived from the cart's own contents (sorted, so line ORDER
 * never changes it). A retry of the SAME cart — a network failure, a double-tapped Checkout
 * button, a reload mid-flight — sends the SAME key, so the server returns the ORIGINAL order
 * instead of buying twice (internal/httpapi's `OrderHandler.checkout`, mirroring `POST /bookings`'
 * own header exactly). Changing the cart before retrying is a genuinely different intent and mints
 * a different key — the same "derive from the stable identity of the thing being retried" rule
 * ../booking/usePlaceBooking.ts's own key follows for a booking draft.
 *
 * C2 review, IMPORTANT 1: checkout shipped with no Idempotency-Key at all, so a retry created a
 * SECOND product order with its own payment link — the exact class of bug slice 1 already fixed
 * for booking creation.
 */
export function checkoutIdempotencyKey(lines: CartLine[]): string {
  return lines
    .map((line) => `${line.productId}:${line.quantity}`)
    .sort()
    .join(",");
}

/**
 * Buys the cart's contents. AUTHENTICATED (role CUSTOMER) — unlike browsing the store, this is the
 * one call in the appliance-store flow that requires a session, which is why CartScreen lives
 * behind RequireAuth.
 *
 * Sends only `product_id`/`quantity` per line — never a price. The backend prices every line
 * itself, from the catalogue's CURRENT sellable price, at this exact call (internal/order's
 * `Checkout`); a customer pays what the server showed them a moment ago, never what the client
 * happened to have cached.
 */
export async function submitCheckout(lines: CartLine[]): Promise<OrderPlaced | null> {
  const response = await checkout({
    body: {
      lines: lines.map((line) => ({ product_id: line.productId, quantity: line.quantity })),
    },
    headers: { "Idempotency-Key": checkoutIdempotencyKey(lines) },
    throwOnError: true,
  });
  return response.data ? toOrderPlaced(response.data) : null;
}

/** Reads an order back — its lines and current payment status. Used to poll while payment is
 *  still PENDING (OrderPaymentScreen) and to recover the order after a reload. */
export async function fetchOrder(orderId: string): Promise<OrderPlaced | null> {
  const response = await getOrder({ path: { id: orderId }, throwOnError: true });
  return response.data ? toOrderPlaced(response.data) : null;
}
