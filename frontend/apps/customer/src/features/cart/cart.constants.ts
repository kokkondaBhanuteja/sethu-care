/** Query keys for the order read (getOrder, polled by OrderPaymentScreen while payment is pending). */
export const CART_QUERY_KEYS = {
  order: (orderId: string) => ["cart", "order", orderId] as const,
} as const;

/** How often OrderPaymentScreen re-checks payment status while the order is still non-terminal —
 *  a fixed, short interval, not ../../features/live's staleness-aware backoff curve: an order's
 *  payment either lands within a few polls or the customer leaves and checks back later. */
export const ORDER_PAYMENT_POLL_MS = 4000;
