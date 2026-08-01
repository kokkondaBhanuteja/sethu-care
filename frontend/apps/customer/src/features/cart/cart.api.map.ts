import type { OrderLineResponse, OrderPaymentResponse, OrderResponse } from "@sethu/api-client";

import type { OrderLine, OrderPayment, OrderPlaced } from "./cart.types";

// PURE mappers: wire shapes in, screen shapes out, no I/O — same rule ../store/store.api.map.ts
// follows.

export function toOrderLine(raw: OrderLineResponse): OrderLine | null {
  if (!raw.product_model_id) return null;
  return {
    productModelId: raw.product_model_id,
    quantity: raw.quantity ?? 0,
    unitPricePaise: raw.unit_price_paise ?? 0,
    lineTotalPaise: raw.line_total_paise ?? 0,
  };
}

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
  const lines = (raw.lines ?? []).map(toOrderLine).filter(isPresent);
  return {
    id: raw.id,
    status: raw.status ?? "PENDING",
    totalPaise: raw.total_paise ?? 0,
    lines,
    payment: toOrderPayment(raw.payment),
  };
}

function isPresent<Value>(value: Value | null): value is Value {
  return value !== null;
}
