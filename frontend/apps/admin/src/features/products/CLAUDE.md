# apps/admin/src/features/products

Scope: The appliance store's admin management surface — slice C1 only (catalogue, images,
browsing; no cart, no checkout). See `docs/superpowers/specs/2026-08-01-appliance-store-design.md`.

Purpose: Create/edit a product, upload its photos, and receive serial-numbered stock. This is where
a product becomes buyable once checkout ships (C2) — receiving stock is the one write here that
matters most for that later slice.

## Desktop-only, by product rule — not by a shell split in this folder

Every route this feature serves (`/products`, `/products/new`, `/products/:productId`) is
`SURFACES.desktopOnly` in `routes/routes.constants.ts`, the same tier as Payouts and Services (spec
§1.5: batch/back-office work, not phone work). `routes/AppRoutes.tsx` wraps them in `SurfaceGuard`,
so a phone deep link renders the "Best on desktop" notice rather than this feature's own screens.

That is why `ProductDetailScreen.tsx` (the form + images + stock composition) has **no**
`.desktop.tsx`/`.mobile.tsx` split — it can only ever render on a wide viewport. Only the LIST
still picks a shell variant (`ProductsList.desktop.tsx` table vs. `ProductsList.mobile.tsx` cards,
mirroring the rest of the console): a phone reaching `/products` before the surface guard fires (or
after a future widening of the surface rule) should not be stranded on a stale layout decision made
here.

## Contents

| File                          | Responsibility                                                    |
| ------------------------------ | ------------------------------------------------------------------ |
| `products.types.ts`             | Post-mapper shapes                                                 |
| `products.constants.ts`         | Query keys                                                         |
| `products.api.map.ts`           | Wire ↔ screen mappers, and screen values → request bodies          |
| `products.api.ts`               | **The only data boundary.** Real when `env.useMocks` is false      |
| `products.mock.ts`              | In-memory mock store (dev / e2e)                                   |
| `products.cloudinary.ts`        | The client-side PUT to Cloudinary, using the signature the backend minted |
| `useProducts.ts`                | The list read                                                       |
| `useProduct.ts`                 | The detail read + every mutation (create/update/upload-image/receive-stock) |
| `ProductsList.desktop.tsx` / `.mobile.tsx` | The two shells for `/products`                          |
| `ProductForm.tsx`                | Create/edit — shared, since the fields barely differ               |
| `ProductImages.tsx`              | The gallery + upload button                                        |
| `ProductStock.tsx`               | Receive stock (serials, one per line) + the resulting unit list    |
| `ProductDetailScreen.tsx`        | Composes the three above for `/products/new` and `/products/:productId` |

## The image upload flow mirrors the technician work-photo flow exactly

`internal/httpapi/photos.go`'s shape — sign → client PUTs the file straight to Cloudinary → record,
verified server-side — is reused unchanged, just scoped to a product instead of a booking:
`useProduct.uploadImage` calls `signProductImageUpload` (→ `POST /ops/products/{id}/images/signature`),
then `products.cloudinary.ts`'s `uploadToCloudinary` PUTs the file directly using that signature (the
bytes never touch our server), then `recordProductImage` (→ `POST /ops/products/{id}/images`) sends
back the `public_id`/`version`/`signature` Cloudinary returned, which the backend re-verifies before
storing anything.

## A product cannot be marked sellable with no image — enforced upstream, not restated here

`ProductForm`'s Sellable switch is `disabled` while `hasImage` is false (a UX nudge only). The REAL
enforcement is a Postgres trigger
(`backend/db/migrations/00031_product_catalogue_and_images.sql`), which the backend translates into
a plain 422; this feature does not re-implement that check, it only reflects the state
(`hasImage`) so the switch does not invite a request that will fail.

## Money

`lib/format`'s `formatMoneyWhole`/`formatMoney` — never a hand-rolled `toLocaleString`. The list and
form both work in **paise** (`AdminProduct.listPricePaise`) for arithmetic/display; `ProductForm`
sends `listPrice` as the rupee STRING the operator typed, unmodified, straight to the backend's
`money.FromRupees`-compatible field — no client-side paise↔rupee conversion happens on write.

## Audited — every write, actor from the token

`lib/permissions/actions.ts`'s four `product.*` policies are `audited: true`, same as almost
everything else in the registry. `internal/catalog/products.go`'s `CreateProductModel`/
`UpdateProductModel`/`AddProductImage`/`ReceiveStock` each write an `audit_logs` row (action,
entity, before/after snapshot) inside the SAME transaction as the change — see that file, and
`internal/providerops`'s standing writes / `internal/ledger`'s `DepositOnBehalf` for the shape it
mirrors. The acting admin is always `userFromContext(ctx).ID` in `internal/httpapi/
admin_products.go`, never a field on any request body — none of the four DTOs carries one.

## Boundaries

- No sibling-feature imports. `products.api.ts` is the only place the generated SDK is called.
- `products.mock.ts` is never imported outside `products.api.ts`.
- Category options come from the PUBLIC `listCategories` read (the same one
  `apps/customer/src/features/catalog` browses with) — there is no admin-only category list to
  duplicate it with, and no category CRUD lives in this feature.

## Impacted modules

`routes/routes.constants.ts` (`ROUTES.products`/`productNew`/`productDetail`, `ROUTE_TABLE`),
`routes/AppRoutes.tsx`, `layouts/navigation.constants.ts` (the "Finance & config" sidebar group —
the one REAL entry there, no `comingSoon`), `features/settings/settings.constants.ts`
(`MORE_DESKTOP_ITEMS`), `lib/permissions/actions.ts`, the `adminProducts` i18n namespace (English
only, like every other admin namespace — see the root admin CLAUDE.md).
