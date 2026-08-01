// The shapes this feature works in. OrderPlaced/OrderLine/OrderPayment are POST-MAPPER shapes for
// what checkout/getOrder return — same "every field required, huma's FieldsOptionalByDefault
// narrowed once at the boundary" rule ../store/store.types.ts follows.
//
// CartLine itself is NOT defined here — it is app-shared (../../queries/cart.types.ts), because
// ../store/ProductDetailScreen.tsx adds to the cart and this feature owns every screen that reads
// it (Part 3.2's promote-upward rule; see ../../queries/cart.store.ts's own doc). Re-exported so
// this feature's own files can still `import type { CartLine } from "./cart.types"` alongside its
// other types.
export type { CartLine } from "../../queries/cart.types";

export interface OrderLine {
  productModelId: string;
  quantity: number;
  /** The FROZEN price checkout captured — the authoritative number, unlike CartLine's preview. */
  unitPricePaise: number;
  lineTotalPaise: number;
}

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
  status: string;
  totalPaise: number;
  lines: OrderLine[];
  /** Null only if checkout's own response carried no payment sub-object — should not happen in
   *  practice (checkout always opens one), but the mapper does not assume it. */
  payment: OrderPayment | null;
}
