# apps/customer/src/features/store

Scope: The appliance store's browse and detail screens — slice C1 only (catalogue, images,
browsing). See `docs/superpowers/specs/2026-08-01-appliance-store-design.md`.

Purpose: Let a customer see what appliances SETHU-CARE sells, what they cost, and whether one is in
stock, before any cart or payment exists. **There is no buy button anywhere in this feature** — cart
and checkout are slice C2, and building them here would make this change unreviewable on its own.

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
| `ProductDetailBody.tsx`         | Detail body — props only, no buy button                                  |
| `ProductDetailScreen.tsx`       | Detail screen: the read and the not-found branch                          |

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

## Navigation

Added as a fourth tab (`common:nav.store`, `TABS` in `routes/routes.constants.ts`) — a first-class
top-level surface alongside Home/Bookings/Account, not a link buried inside the service catalogue.
`TabBar`/`DesktopNav` both read `TABS` generically, so this was one array entry plus one icon-map
entry (`ShoppingBag`), not a change to either component's structure.

## Boundaries

- Bodies stay props-only, same rule as `../catalog`.
- Fixtures are post-mapper and imported by stories only.
- No sibling-feature imports. There is nowhere to hand off to yet (no cart) — that hand-off is C2's
  job to add, not this feature's to anticipate.

## Impacted modules

`App.tsx`'s route table (`/store`, `/store/:productId`), `routes/routes.constants.ts` (`ROUTES`,
`ROUTE_PATTERNS`, `TABS`, `PUBLIC_ROUTES`), `layouts/TabBar.tsx`'s icon map, the `store` i18n
namespace (en/hi/te, all real translations — no Part 15 placeholder exception was needed here).
