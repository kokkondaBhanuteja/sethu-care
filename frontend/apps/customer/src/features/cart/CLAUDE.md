# apps/customer/src/features/cart

Scope: The appliance store's cart, checkout, and product-order payment — slice C2. See
`docs/superpowers/specs/2026-08-01-appliance-store-design.md`. C1 (`../store`) shipped browse and
detail with deliberately no buy button; this feature is the hand-off it left for later.

## Contents

| File                          | Responsibility                                                          |
| ----------------------------- | ------------------------------------------------------------------------ |
| `cart.types.ts`                 | `OrderPlaced`/`OrderLine`/`OrderPayment` (post-mapper); re-exports `CartLine` from `../../queries/cart.types` |
| `cart.constants.ts`             | Query keys for the order read                                            |
| `cart.api.ts`                    | **The only data boundary.** `submitCheckout`, `fetchOrder`               |
| `cart.api.map.ts`                | Pure mappers off `OrderResponse`                                          |
| `cart.fixtures.ts`               | Post-mapper fixtures, imported by stories only                            |
| `CartBody.tsx`                   | The line list — props only                                                |
| `CartEmpty.tsx`                  | Standalone empty state, with a way back to the store                      |
| `CartScreen.tsx`                 | Data-owning: the cart, the checkout mutation                              |
| `OrderPaymentBody.tsx`           | The placed order's payment — props only                                   |
| `OrderPaymentScreen.tsx`         | Data-owning: polls `getOrder` while payment is still PENDING              |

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
  is the list price at the moment a line was added; `OrderLine.unitPricePaise` (what checkout
  returns) is the FROZEN, authoritative number. `CartBody` renders the former; `OrderPaymentBody`
  and everything after checkout render the latter. Same discipline `../booking/ConfirmScreen.tsx`'s
  discount preview already follows for a booking's total.
- **Checkout sends only `product_id`/`quantity` per line — never a price.** The backend prices
  every line itself from the catalogue's current sellable price
  (`internal/order.Service.Checkout`); see `cart.api.ts`'s `submitCheckout` doc.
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
- **`OrderPaymentScreen` polls on a fixed short interval (4s) while pending, off once paid** — not
  `../live`'s staleness-aware backoff curve. An order's payment either lands within a handful of
  polls or the customer leaves and checks back later; it does not warrant that screen's dedicated
  clock-tick/staleness machinery, built for a booking a customer watches continuously for minutes.
- **No item-count badge on the cart link** (`../store/CartLink.tsx`). A badge would need
  `features/store` to read the cart store, which — even though the store itself lives at
  `queries/`, not inside this feature — `../store/CLAUDE.md`'s own boundaries still keep out of
  that feature's screens on purpose (see that file). Left as a plain, unbadged icon link; a badge is
  a reasonable follow-up, not an oversight.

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
