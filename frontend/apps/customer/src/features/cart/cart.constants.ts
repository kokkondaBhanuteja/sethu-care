/** Query keys for the order read (getOrder, polled by OrderPaymentScreen while payment is pending). */
export const CART_QUERY_KEYS = {
  order: (orderId: string) => ["cart", "order", orderId] as const,
} as const;
