import type { OrderStatus } from "@sethu/domain";

// The shapes this feature works in. OrderPlaced/OrderPayment are POST-MAPPER shapes for what
// checkout/getOrder return — same "every field required, huma's FieldsOptionalByDefault narrowed
// once at the boundary" rule ../store/store.types.ts follows.
//
// CartLine itself is NOT defined here — it is app-shared (../../queries/cart.types.ts), because
// ../store/ProductDetailScreen.tsx adds to the cart and this feature owns every screen that reads
// it (Part 3.2's promote-upward rule; see ../../queries/cart.store.ts's own doc). Re-exported so
// this feature's own files can still `import type { CartLine } from "./cart.types"` alongside its
// other types.
export type { CartLine } from "../../queries/cart.types";

// NOTE: OrderResponse's `lines`/`total_paise` are NOT modelled here. Every screen this feature
// renders after checkout shows the PAYMENT'S own amount (OrderPayment.amount, the authoritative
// figure the customer actually owes) — never a second, redundant total computed from the order's
// line items. Add an OrderLine shape back only once a screen genuinely needs to render the order's
// contents (a receipt/order-history view, say) — until then it is dead code no test can catch.

export interface OrderPayment {
  reference: string;
  /**
   * A bare decimal STRING from the server ("599.00"), the same non-paise shape
   * `../payment/PaymentBody.tsx`'s `PaymentDetails.amount` carries — goes through
   * `formatRupeeString`, never rendered verbatim.
   */
  amount: string;
  isPaid: boolean;
  /** A `upi://` intent, or (once Razorpay is configured) a hosted `https://` payment link. Empty
   *  once the order is paid — there is nothing left to collect. */
  paymentLink: string;
}

export interface OrderPlaced {
  id: string;
  /** @sethu/domain's OrderStatus, never a raw string — see cart.api.map.ts's toOrderPlaced, which
   *  parses it and defaults to PENDING on an unparseable value. OrderPaymentScreen's poll
   *  predicate reads this (via isTerminalOrderStatus), not just OrderPayment.isPaid, so a
   *  REFUNDED/CANCELLED order stops polling too. */
  status: OrderStatus;
  /** Null only if checkout's own response carried no payment sub-object — should not happen in
   *  practice (checkout always opens one), but the mapper does not assume it. */
  payment: OrderPayment | null;
}
