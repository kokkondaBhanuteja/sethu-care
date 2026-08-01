// THE ONLY PLACE A URL IS WRITTEN. Every link, redirect and guard reads from here, so renaming a
// route is one edit and a typo is a compile error rather than a dead link nobody notices.

export const ROUTES = {
  home: "/",
  services: "/services",
  service: (serviceId: string) => `/services/${serviceId}`,
  /** The appliance store's browse screen — unauthenticated (see PUBLIC_ROUTES below); cart and
   *  checkout are a separate route (`cart`, below), reached from the "Add to cart" button on the
   *  detail screen this hands off to (see docs/superpowers/specs/2026-08-01-appliance-store-design.md). */
  store: "/store",
  product: (productId: string) => `/store/${productId}`,
  /** The appliance store's cart — slice C2 (cart, checkout, payment — see
   *  docs/superpowers/specs/2026-08-01-appliance-store-design.md). Requires a session (RequireAuth
   *  in App.tsx): checkout is the one call in this flow the backend gates to role CUSTOMER. */
  cart: "/cart",
  /** Payment for a placed PRODUCT order — the appliance-store counterpart of `payment` below, which
   *  is for a booking. Two routes, not one, because the two responses (OrderResponse's nested
   *  `payment` vs. PaymentResponse) and the two ownership checks are genuinely different endpoints
   *  (see internal/httpapi's OrderHandler vs. PaymentHandler). */
  orderPayment: (orderId: string) => `/orders/${orderId}/payment`,
  signIn: "/sign-in",
  address: "/address",
  confirm: "/confirm",
  /** The live-booking screen — the spine of the product. */
  booking: (bookingId: string) => `/bookings/${bookingId}`,
  payment: (bookingId: string) => `/bookings/${bookingId}/payment`,
  review: (bookingId: string) => `/bookings/${bookingId}/review`,
  bookings: "/bookings",
  account: "/account",
} as const;

/**
 * Path PATTERNS for <Route path>. Kept separate from ROUTES because a route definition needs
 * `/bookings/:bookingId` while a link needs `/bookings/abc-123`, and conflating the two is how an
 * app ends up navigating to a literal ":bookingId".
 */
export const ROUTE_PATTERNS = {
  home: "/",
  services: "/services",
  service: "/services/:serviceId",
  store: "/store",
  product: "/store/:productId",
  cart: "/cart",
  orderPayment: "/orders/:orderId/payment",
  signIn: "/sign-in",
  address: "/address",
  confirm: "/confirm",
  booking: "/bookings/:bookingId",
  payment: "/bookings/:bookingId/payment",
  review: "/bookings/:bookingId/review",
  bookings: "/bookings",
  account: "/account",
  notFound: "*",
} as const;

/**
 * The tabs, in bar order.
 *
 * Deliberately not "Offers": there is no offers feature in slice 1, and a tab that opens an empty
 * screen is worse than one that is not there. `common:nav.*` still carries the key for when it is
 * real. "Store" is real (browse + detail, with cart/checkout reached from the detail screen's own
 * "Add to cart" — see docs/superpowers/specs/2026-08-01-appliance-store-design.md).
 */
export const TABS = [
  { path: ROUTES.home, labelKey: "nav.home" },
  { path: ROUTES.store, labelKey: "nav.store" },
  { path: ROUTES.bookings, labelKey: "nav.bookings" },
  { path: ROUTES.account, labelKey: "nav.account" },
] as const;

export type TabDefinition = (typeof TABS)[number];

/**
 * Routes reachable WITHOUT a session. Browsing the catalog is anonymous on purpose — the backend's
 * listCategories and listServices carry no security requirement, and asking someone to create an
 * account before they can see whether you offer what they need loses them at the door.
 */
export const PUBLIC_ROUTES: readonly string[] = [
  ROUTES.home,
  ROUTES.services,
  ROUTES.store,
  ROUTES.signIn,
  // Account is public because it owns the LANGUAGE switch. Someone who cannot read English needs to
  // change language before they can get through sign-in, so gating this tab would strand exactly the
  // customers the trilingual support exists for. The screen shows its anonymous variant instead.
  ROUTES.account,
] as const;
