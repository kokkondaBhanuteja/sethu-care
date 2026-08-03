import { checkout, getOrder } from "@sethu/api-client";

import { toOrderPlaced } from "./cart.api.map";
import type { CartLine, OrderPlaced } from "./cart.types";

// THE ONLY DATA BOUNDARY for this feature — same rule ../store/store.api.ts follows (this app has
// no mock transport, see apps/customer/CLAUDE.md).

/**
 * A deterministic Idempotency-Key derived from the cart's own contents (sorted, so line ORDER
 * never changes it) AND the chosen delivery address. A retry of the SAME purchase — a network
 * failure, a double-tapped Checkout button, a reload mid-flight — sends the SAME key, so the server
 * returns the ORIGINAL order instead of buying twice (internal/httpapi's `OrderHandler.checkout`,
 * mirroring `POST /bookings`' own header exactly). Changing the cart before retrying is a genuinely
 * different intent and mints a different key — the same "derive from the stable identity of the
 * thing being retried" rule ../booking/usePlaceBooking.ts's own key follows for a booking draft.
 *
 * WHY THE ADDRESS IS PART OF THE KEY. A purchase is not "these appliances", it is "these
 * appliances, to THIS door" — the delivery address is captured at checkout precisely because it is
 * part of what is being bought (backend/db/migrations/00037_order_delivery_address.sql). The
 * backend replays a key by returning the FIRST response it stored for it (`audit.
 * ReplayCustomerAction`); it never compares the retried body against the original. So if the
 * address were left out and a customer corrected their address after an ambiguous failure — the
 * one realistic reason anyone changes ONLY the address and taps Checkout again — the server would
 * hand back the original order and a refrigerator would be delivered, silently, to the address
 * they just corrected away from. Nothing on any screen would reveal it.
 *
 * The cost of including it is the mirror case: a genuinely-succeeded first order plus a changed
 * address yields a SECOND order rather than a replay. That is the better failure, and it is also
 * far harder to reach — a successful checkout clears the cart and replaces this screen with the
 * payment screen (CartScreen's `onSuccess`), so a customer only gets back here after a checkout
 * that VISIBLY failed. A visible duplicate order the customer can see and cancel beats an
 * invisible delivery to the wrong house.
 *
 * C2 review, IMPORTANT 1: checkout shipped with no Idempotency-Key at all, so a retry created a
 * SECOND product order with its own payment link — the exact class of bug slice 1 already fixed
 * for booking creation.
 */
export function checkoutIdempotencyKey(lines: CartLine[], deliveryAddressId: string): string {
  const cart = lines
    .map((line) => `${line.productId}:${line.quantity}`)
    .sort()
    .join(",");
  return `${deliveryAddressId}|${cart}`;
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
 *
 * `deliveryAddressId` is REQUIRED by the contract (internal/order's `ErrAddressRequired`) and must
 * name one of the caller's OWN saved addresses — ownership is verified server-side before the order
 * is written (`ErrAddressNotOwned`), so this app never has to be trusted about it. Without it the
 * appliance.sold consumer had nothing but the customer's DEFAULT saved address to guess from, and a
 * first-time buyer with none got no delivery booking at all.
 */
export async function submitCheckout(
  lines: CartLine[],
  deliveryAddressId: string,
): Promise<OrderPlaced | null> {
  const response = await checkout({
    body: {
      lines: lines.map((line) => ({ product_id: line.productId, quantity: line.quantity })),
      delivery_address_id: deliveryAddressId,
    },
    headers: { "Idempotency-Key": checkoutIdempotencyKey(lines, deliveryAddressId) },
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
