import { checkout, getOrder } from "@sethu/api-client";

import { toOrderPlaced } from "./cart.api.map";
import type { CartLine, OrderPlaced } from "./cart.types";

// THE ONLY DATA BOUNDARY for this feature — same rule ../store/store.api.ts follows (this app has
// no mock transport, see apps/customer/CLAUDE.md).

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
