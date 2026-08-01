# apps/customer/src/features/store

Scope: The appliance store's browse and detail screens. See
`docs/superpowers/specs/2026-08-01-appliance-store-design.md`.

Purpose: Let a customer see what appliances SETHU-CARE sells, what they cost, and whether one is in
stock — and, as of slice C2, add one to the cart. Cart, checkout and payment themselves are
`../cart`; this feature's own screens stop at "add to cart".

## Contents

| File                          | Responsibility                                                          |
| ----------------------------- | ------------------------------------------------------------------------ |
| `store.types.ts`               | Post-mapper shapes — every field required                               |
| `store.api.ts`                  | **The only data boundary.** No mock branch (see the app's CLAUDE.md)      |
| `store.api.map.ts`              | Pure mappers                                                              |
| `store.constants.ts`            | Query keys                                                                |
| `store.fixtures.ts`             | Post-mapper fixtures, **imported by stories only**                        |
| `useStore.ts`                   | The browse read                                                           |
| `StoreBody.tsx`                 | Browse body — props only                                                  |
| `StoreSkeleton.tsx` · `StoreEmpty.tsx` | Standalone state components                                        |
| `StoreScreen.tsx`               | Data-owning browse screen                                                 |
| `ProductDetailBody.tsx`         | Detail body — props only, now including the "Add to cart" button (C2)     |
| `ProductDetailScreen.tsx`       | Detail screen: the read, the not-found branch, and the add-to-cart handler |
| `CartLink.tsx`                  | The one hand-off into `../cart` — see below                               |

## Business logic

- **Both reads are unauthenticated.** `listProducts`/`getProduct` carry no security requirement in
  the contract, mirroring `../catalog`'s reasoning exactly: someone can see what's on sale before
  being asked for a phone number.
- **The backend filters `is_sellable`, this feature does not re-filter.** `listProducts` already
  returns only sellable models; `getProduct` 404s for a draft by id too (backend's
  `GetSellableProductModel`), so a guessed or shared id of an in-progress product cannot leak it.
- **In stock is a plain boolean here, not a count.** `ProductResponse.in_stock` is derived
  server-side from unsold `product_units` (never a stored counter — see
  `backend/internal/catalog/products.go`). This slice shows in-stock/out-of-stock only; an exact
  count would read as a promise ("3 left!") this screen cannot back with a purchase path yet.
- **Money is `list_price_paise` (int), formatted via `@sethu/domain`'s `formatPaise`.**
  `ProductResponse.list_price` is the rupee SEND format (what `money.FromRupees` accepts) and is
  never read for display — `store.api.map.ts` drops it on the wire-to-screen boundary entirely
  rather than leaving it around to be reached for by mistake, the exact bug `@sethu/domain`'s own
  CLAUDE.md warns four other screens already shipped once.
- **A product needs several photos, and the detail screen switches between all of them** via a
  thumbnail strip — an appliance shopper who cannot see the back of a washing machine does not buy
  one. `AspectImage` (from `@sethu/ui-web`) reserves the hero's box before either the first or a
  later photo loads, so neither jumps the layout.
- **No image is a survivable shape, not an error.** The backend enforces "no sellable product ships
  imageless" in its own layer (a trigger — see that package's docs); this feature still renders an
  empty `images` array via `AspectImage`'s tinted placeholder rather than assuming it can never
  happen, because a mapper should not depend on an invariant enforced three layers away to avoid a
  blank screen.

## The cart hand-off (slice C2)

`ProductDetailScreen.tsx` adds a line via `useCartStore` (`../../queries/cart.store.ts` — an
APP-SHARED store, not owned by this feature or `../cart`; see that file's own doc for why it is
promoted rather than living in either) and navigates to `/cart`. This is the one place this feature
writes to state outside itself, and it is a route/app-layer import, not a `../cart` import — this
feature still never imports a sibling feature's files directly, the boundary rule below is
unchanged in spirit.

`CartLink.tsx` (shared by `StoreScreen.tsx` and `ProductDetailScreen.tsx`'s `AppBar`s) is a PLAIN
route reference — `<Link to={ROUTES.cart}>` plus a static icon, no item-count badge. This is a
SCOPE decision, not a boundary one: `ProductDetailScreen.tsx` already imports `useCartStore` for
`addLine`, so reading `lines.length` for a badge from that same import would be exactly as
legitimate as `../booking/ConfirmScreen.tsx` reading `queries/useSubscription` — nothing in the
boundary below stops it. Left unbadged only because nothing in this slice needed it yet.

## Navigation

Added as a fourth tab (`common:nav.store`, `TABS` in `routes/routes.constants.ts`) — a first-class
top-level surface alongside Home/Bookings/Account, not a link buried inside the service catalogue.
`TabBar`/`DesktopNav` both read `TABS` generically, so this was one array entry plus one icon-map
entry (`ShoppingBag`), not a change to either component's structure.

## Boundaries

- Bodies stay props-only, same rule as `../catalog`.
- Fixtures are post-mapper and imported by stories only.
- No `../cart` import, still. The cart hand-off above is a route reference (`ROUTES.cart`) and an
  app-shared store (`../../queries/cart.store.ts`) — never `../cart`'s own files. That is what
  keeps this feature reviewable (and Storybook-able) without pulling in checkout/payment at all.

## Impacted modules

`App.tsx`'s route table (`/store`, `/store/:productId`), `routes/routes.constants.ts` (`ROUTES`,
`ROUTE_PATTERNS`, `TABS`, `PUBLIC_ROUTES`), `layouts/TabBar.tsx`'s icon map, the `store` i18n
namespace (en/hi/te, all real translations — no Part 15 placeholder exception was needed here; C2
added `nav.cart`/`detail.addToCart`, same real-translation standard).
