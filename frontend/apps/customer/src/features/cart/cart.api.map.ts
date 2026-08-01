import type { OrderPaymentResponse, OrderResponse } from "@sethu/api-client";
import { parseOrderStatus } from "@sethu/domain";

import type { OrderPayment, OrderPlaced } from "./cart.types";

// PURE mappers: wire shapes in, screen shapes out, no I/O — same rule ../store/store.api.map.ts
// follows. OrderResponse's `lines`/`total_paise` are deliberately NOT mapped — see cart.types.ts's
// own note on why.

export function toOrderPayment(raw: OrderPaymentResponse | undefined): OrderPayment | null {
  if (!raw?.reference) return null;
  return {
    reference: raw.reference,
    amount: raw.amount ?? "",
    // "CAPTURED" is ledger.PaymentStatus's own value for a landed UPI payment — the same string
    // ../payment/PaymentScreen.tsx already checks against for a booking's collection.
    isPaid: raw.status === "CAPTURED",
    paymentLink: raw.payment_link ?? "",
  };
}

export function toOrderPlaced(raw: OrderResponse): OrderPlaced | null {
  if (!raw.id) return null;
  return {
    id: raw.id,
    // Defaults to PENDING on an unparseable/missing value — the conservative direction: a status
    // this mapper cannot read stays "there might still be something to poll for", not "done".
    status: parseOrderStatus(raw.status) ?? "PENDING",
    payment: toOrderPayment(raw.payment),
  };
}
