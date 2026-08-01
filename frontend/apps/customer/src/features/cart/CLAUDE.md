# apps/customer/src/features/cart

Scope: The appliance store's cart, checkout, and product-order payment — slice C2. See
`docs/superpowers/specs/2026-08-01-appliance-store-design.md`. C1 (`../store`) shipped browse and
detail with deliberately no buy button; this feature is the hand-off it left for later.

## Contents

| File                          | Responsibility                                                          |
| ----------------------------- | ------------------------------------------------------------------------ |
| `cart.types.ts`                 | `OrderPlaced`/`OrderPayment` (post-mapper); re-exports `CartLine` from `../../queries/cart.types` |
| `cart.constants.ts`             | Query keys for the order read; `ORDER_PAYMENT_POLL_MS`                    |
| `cart.api.ts`                    | **The only data boundary.** `submitCheckout` (+ `checkoutIdempotencyKey`), `fetchOrder` |
| `cart.api.map.ts`                | Pure mappers off `OrderResponse`                                          |
| `cart.api.test.ts`               | `checkoutIdempotencyKey`'s stability/order-independence; the mappers' collapse-to-null and status-default cases |
| `cart.fixtures.ts`               | Post-mapper fixtures, imported by stories only                            |
| `CartBody.tsx`                   | The line list — props only                                                |
| `CartEmpty.tsx`                  | Standalone empty state, with a way back to the store                      |
| `CartScreen.tsx`                 | Data-owning: the cart, the checkout mutation                              |
| `OrderPaymentBody.tsx`           | The placed order's payment — props only                                   |
| `OrderPaymentScreen.tsx`         | Data-owning: polls `getOrder` while the order is non-terminal              |

## The cart is CLIENT-STATE, not a server table — and it lives OUTSIDE this feature

The decision, and why: C1/C2's design has no draft-cart table or endpoint — `order_items` only
exists once `internal/order.Service.Checkout` runs, so a cart the customer is still building has
nothing server-side to attach to. Inventing one would mean writing (and reconciling) rows for every
abandoned cart, which is most of them. So the cart is client-state, the same shape
`../booking/draft.store.ts` already uses for the in-progress booking draft — and **persisted**, for
the identical reason that store is: "a cart that evaporates on refresh is a real complaint." A
customer who adds a washing machine, backgrounds the app to compare prices, and comes back to
nothing has lost real intent, not just a UI state.

**The store itself (`useCartStore`) lives in `../../queries/cart.store.ts`, not here.** This is
Part 3.2's promote-upward rule, not an accident: `../store/ProductDetailScreen.tsx` ADDS lines to
the cart (the "Add to cart" button), and this feature owns every screen that reads, edits and
clears it. Neither feature may import the other directly, so the shared piece moved to the parent —
exactly the shape `queries/useSubscription` already established for `features/account` +
`features/booking`. `cart.types.ts` re-exports `CartLine` purely so this feature's own files can
still `import type { CartLine } from "./cart.types"` alongside its own types without every call
site reaching two levels up.

**The tradeoff this accepts, deliberately:** a cart added on one device does not appear on another,
and stock/price can move between "added to cart" and "checked out". Both are already true of the
backend's own design — checkout CHECKS stock and FREEZES price at that exact call, never earlier
(see `internal/order`'s CLAUDE.md on why that is a CHECK, not a reservation). A single-device,
best-effort cart adds nothing on top of a race the backend already accepts; a server cart would not
remove that race, only move where it lives — while adding a whole table for carts that are mostly
abandoned.

## Business logic

- **Prices shown while shopping are a PREVIEW, never claimed as final.** `CartLine.unitPricePaise`
  is the list price at the moment a line was added; the customer's actual charge is only ever
  resolved server-side, at checkout (`internal/order.Service.Checkout` freezes it onto
  `order_items.unit_price_paise`). What the customer sees AFTER checkout is `OrderPayment.amount` —
  the order's total, computed server-side from those frozen per-line prices — not a client-side
  re-sum of anything. `OrderResponse`'s own `lines`/`total_paise` are not modelled or rendered here
  at all (see `cart.types.ts`'s note) — there is currently no screen that shows a line-by-line
  receipt, only the one total the customer owes.
- **Checkout sends only `product_id`/`quantity` per line — never a price.** The backend prices
  every line itself from the catalogue's current sellable price
  (`internal/order.Service.Checkout`); see `cart.api.ts`'s `submitCheckout` doc.
- **Checkout carries a deterministic `Idempotency-Key`**, derived from the cart's own sorted
  contents (`cart.api.ts`'s `checkoutIdempotencyKey`) — a retry of the SAME cart (network failure,
  a double-tapped Checkout button, a reload mid-flight) returns the ORIGINAL order instead of
  buying twice, the same header `../booking/usePlaceBooking.ts` sends for `createDraftBooking`.
  Changing the cart before retrying mints a different key, on purpose: that is a genuinely
  different intent, not a replay.
- **Stock is CHECKED at checkout, never reserved by this app either.** A 422
  (`order.ErrInsufficientStock`) surfaces through the app-wide mutation-error toast
  (`lib/query/queryClient.ts`) — this feature does not attempt to pre-validate quantity against
  stock client-side, because the authoritative count is only ever the backend's live read.
- **`OrderPaymentBody` is NOT `../payment/PaymentBody.tsx` reused, and that is deliberate, not a
  missed reuse opportunity.** The two data shapes differ (`OrderResponse`'s nested `payment` vs. a
  top-level `PaymentResponse`), the copy differs (an order vs. a booking), and — the genuine
  functional difference — an order's `payment_link` can be a hosted `https://` Razorpay link once
  Razorpay is configured (`internal/httpapi`'s `OrderHandler`), which opens on desktop web exactly
  like any other link; a booking's `upi_link` never is. Forcing a shared component today would mean
  threading translated strings through props or standing up a new shared i18n namespace for ONE
  caller on each side — a real promotion, but one whose right shape is not yet clear with only two
  callers. Duplicated on purpose, the same tradeoff `@sethu/domain`'s CLAUDE.md documents for
  `applyDiscountBps`'s two independent implementations: revisit if a THIRD payment surface shows up
  wanting the same shape.
- **`OrderPaymentScreen` polls on a fixed short interval (`ORDER_PAYMENT_POLL_MS`, `cart.constants.ts`)
  while the order is non-terminal, off once it is not** — not `../live`'s staleness-aware backoff
  curve. An order's payment either lands within a handful of polls or the customer leaves and
  checks back later; it does not warrant that screen's dedicated clock-tick/staleness machinery,
  built for a booking a customer watches continuously for minutes. The predicate checks
  `isTerminalOrderStatus` (`@sethu/domain`'s `order.ts`) on the ORDER's own status, not only
  `OrderPayment.isPaid` — a REFUNDED/CANCELLED order (C4) has no payment left to land either, and
  the predicate also stops when there is no data at all (still loading, OR a response the mapper
  could not read), so a permanently-unreadable result does not poll forever.
- **No item-count badge on the cart link** (`../store/CartLink.tsx`) — a SCOPE decision, not a
  boundary one. Correction: an earlier version of this note claimed a badge was blocked by
  `../store/CLAUDE.md`'s boundaries; that was wrong. `ProductDetailScreen.tsx` already imports
  `useCartStore` from `../../queries/cart.store.ts` (for `addLine`) — reading `lines.length` for a
  badge from that SAME import would be exactly as legitimate as `ConfirmScreen.tsx` reading
  `queries/useSubscription`. Left unbadged only because nothing in this slice needed it yet; add
  one the same way if a future screen does.

## Boundaries

- `CartBody`/`OrderPaymentBody` stay props-only.
- `cart.fixtures.ts` is imported by stories only.
- This feature imports `../../queries/cart.store`/`cart.types` (app-shared) and nothing from
  `../store` — the hand-off runs the other way (`../store/CartLink.tsx`, a plain route reference,
  and `ProductDetailScreen.tsx`'s own `addLine` call).

## Impacted modules

`App.tsx`'s route table (`/cart`, `/orders/:orderId/payment`, both behind `RequireAuth`, plus the
cart store's own `hydrate()` call alongside the booking draft's), `routes/routes.constants.ts`
(`ROUTES.cart`/`orderPayment`, `ROUTE_PATTERNS.cart`/`orderPayment` — neither is a `TABS` entry or a
`PUBLIC_ROUTES` entry: cart needs no session to build, but checkout does, so the whole screen sits
behind the guard), the `cart` i18n namespace (en/hi/te, real translations), `../store`'s
`ProductDetailBody.tsx` (the "Add to cart" button), `ProductDetailScreen.tsx` and `StoreScreen.tsx`
(the new `CartLink`), and two new keys in the existing `store` namespace (`nav.cart`,
`detail.addToCart`).
