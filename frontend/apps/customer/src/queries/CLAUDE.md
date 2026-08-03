# apps/customer/src/queries

Scope: App-shared cross-feature state — TanStack Query read hooks, and (as of slice C2) one plain
Zustand store. Feature-specific reads/state stay inside their own feature folder.

Purpose: Data (or state) more than one feature needs, which therefore belongs to neither (Part
3.2's promote-upward rule). Three things live here today: the customer's own subscription
(`GET /me/subscription`), read by both `features/account` and `features/booking`; the cart
(`cart.store.ts`), written by `features/store`'s product detail screen and owned/read by
`features/cart`'s cart and checkout screens; and the customer's saved ADDRESSES
(`address.api.ts` + `useAddressPicker.ts`), read by `features/address`'s booking step and
`features/cart`'s checkout.

## Contents

| File                        | Responsibility                                                             |
| ---------------------------- | --------------------------------------------------------------------------- |
| `subscription.types.ts`      | `Membership` — post-mapper shape, `null` for "nothing to show"             |
| `subscription.api.ts`        | The data boundary: `fetchMembership`, `mapMembership` (exported for its own unit test) |
| `subscription.api.test.ts`   | The mapper's collapse-to-null cases                                        |
| `useSubscription.ts`         | The read: `Membership \| null`, never `isLoading`/`isError` of its own      |
| `cart.types.ts`               | `CartLine` — CLIENT-STATE, not a server record                            |
| `cart.store.ts`               | The persisted cart: `useCartStore` (Zustand + `@sethu/core`'s storage adapter) |
| `cart.store.test.ts`          | Merge-on-add, quantity-below-1-removes, and the hydrate/corrupt-storage cases |
| `address.api.ts`              | The data boundary for addresses: `fetchAddresses`, `saveAddress`, `CustomerAddress`/`NewAddress` |
| `useAddressPicker.ts`         | The read + the add, as one hook: list, selection, add-form state          |

## Addresses — why the READ and the WRITE are one hook here

`address.api.ts` and `useAddressPicker.ts` moved up out of `features/address` when the appliance
store's checkout started needing a delivery address too (`delivery_address_id` on
`POST /orders/checkout` — `backend/db/migrations/00037_order_delivery_address.sql`). Two features,
one behaviour, and features must not import sibling features.

The create MUTATION deliberately rides along with the read instead of going to a `mutations/` folder
of its own, which is the letter of Part 9. "Add an address" only ever happens in order to then
SELECT it, and the auto-select of a newly created address is the seam between the two — the whole
first-time-buyer path runs through that one line. Splitting them across folders would leave half of
one behaviour in each, and would create a `mutations/` folder whose single occupant is meaningless
without the hook next to it (Part 1: create only the folders a feature actually needs). Recorded
here rather than left silent, per Part 15.

## The cart (slice C2) — why it is HERE and not inside a feature

`cart.store.ts`'s own doc comment carries the full reasoning; the short version: the cart has no
server-side counterpart until checkout runs (`internal/order.Service.Checkout`), so it is
client-state, persisted for the same "evaporates on refresh is a real complaint" reason
`features/booking/draft.store.ts` persists the in-progress booking draft. Unlike that draft (used
only by `features/booking`), the cart is written by `features/store` (`ProductDetailScreen.tsx`'s
"Add to cart") and owned by `features/cart` — two features, so it moved up here rather than living
in either, the same promotion `useSubscription` already went through for `features/account` +
`features/booking`.

## The quiet subscription — read this before touching anything here

Full design: `docs/superpowers/specs/2026-08-01-quiet-subscription-design.md`. The one rule that
governs this folder: **`null` means "show nothing", and it covers three unrelated cases on
purpose** — no subscription was ever granted, one lapsed by IST date, and the read is still loading
or failed outright. `useSubscription` deliberately exposes no way to tell those apart. A caller that
could react to "loading" differently from "no subscription" is a caller that could accidentally
render a placeholder, a skeleton, or an error banner shaped like a membership card — which is
exactly the kind of trace a non-member must never see, even for one frame, even on a slow network.

`Membership.discountBps` is basis points (1000 = 10%), read here only for display formatting or for
`@sethu/domain`'s `applyDiscountBps` (`features/booking/ConfirmScreen.tsx`) — never compared,
rounded, or used to gate anything in this folder. The backend is the only place a discount is ever
authoritative; see that function's own doc comment for why the checkout screen still needs a
client-side preview at all.

## Business logic

- `mapMembership` treats `has_subscription` falsy, or any of `plan_name`/`valid_until` missing
  despite `has_subscription: true`, or an unparseable `valid_until`, as the SAME "nothing" —
  `null`. A malformed partial payload must fail closed, never render a blank plan name or a NaN
  discount.
- Five-minute `staleTime` on the query: a plan changes only via an ops grant/revoke, never from
  anything the customer does in this app, so aggressive refetching buys nothing.
- `useCartStore.addLine` merges into an existing line for the same `productId` rather than pushing
  a duplicate — both because two rows for one appliance reads as a bug to a customer, and because
  the backend's `order_items_order_model_idx` UNIQUE(order_id, product_model_id) would refuse the
  resulting order otherwise (`internal/order`'s own `mergeLines` is the backend-side twin of this
  same guard, for a cart line added twice by a client bug rather than merged eagerly here).
  `setQuantity` below 1 removes the line — there is no zero-quantity row to render.

## Dependencies

`@sethu/api-client` (`mySubscription`, `MySubscriptionOutputBody`, `listAddresses`,
`createAddress`, `AddressResponse`), `@tanstack/react-query`, `zustand` + `@sethu/core`
(`loadPreference`/`savePreference` — `cart.store.ts` only).

## Boundaries

- Components never import `subscription.api.ts` or `address.api.ts` directly — always the hook
  (`useSubscription`, `useAddressPicker`); `components/address/*` takes the hook's state as a prop.
- `ADDRESS_QUERY_KEY` is private to `useAddressPicker.ts` on purpose: one key, so an address added
  from either flow refreshes the other, and nothing outside can invalidate it out of band.
- Nothing in this folder does date/percentage FORMATTING for display — that stays in the feature
  component that renders it (`features/account/MembershipCard.tsx`), because a post-mapper `Date` is
  what a story fixture should hold, not a pre-formatted string tied to one locale.
- `cart.store.ts` holds ONLY the cart's own state and persistence — no checkout call, no payment
  logic. Those stay in `features/cart`, the same split `draft.store.ts` keeps from
  `features/booking/usePlaceBooking.ts`.

## Impacted modules

`features/account/AccountScreen.tsx` + `MembershipCard.tsx`, `features/booking/ConfirmScreen.tsx` +
`BookingPriceSummary.tsx`, `features/store/ProductDetailScreen.tsx` (writes to the cart),
`features/cart/*` (owns every screen that reads it), `App.tsx` (hydrates it at boot alongside the
booking draft and the session), `features/address/AddressScreen.tsx` +
`features/cart/CartScreen.tsx` (both call `useAddressPicker`), `components/address/*` (renders it).
