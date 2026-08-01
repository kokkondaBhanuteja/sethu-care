/** One line of the cart — CLIENT-STATE, not a server record. See cart.store.ts's own doc for why
 *  the cart lives here (app-shared) rather than inside features/cart: features/store's product
 *  detail screen ADDS to it, features/cart owns the screens that read/edit/clear it — Part 3.2's
 *  promote-upward rule for anything two features need. */
export interface CartLine {
  productId: string;
  brand: string;
  model: string;
  /** Null when the product has no photo yet — AspectImage's tinted placeholder handles that the
   *  same way ../features/store/store.fixtures.ts's noImageProduct already does. */
  imageUrl: string | null;
  /**
   * Paise, the CURRENT list price at the moment this line was added — for the client-side running
   * total ONLY. The backend re-derives and FREEZES the real price at checkout
   * (order_items.unit_price_paise, internal/order.Service.Checkout); a customer pays what the
   * server showed them at checkout, never this cached preview.
   */
  unitPricePaise: number;
  quantity: number;
}
