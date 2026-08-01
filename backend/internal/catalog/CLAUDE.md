# internal/catalog — CLAUDE.md

## Purpose
Owns the HSOS service tree: categories, skills, services, priced variants, and the dynamic questions asked at booking time. Adding a service is an INSERT, never a deploy.

## Responsibilities
- Public reads: `ListCategories`, `ListServices` (services + active variants, assembled from two queries), `GetService` (variants + booking-time questions).
- Admin writes: `CreateCategory`, `CreateService`, `CreateVariant`.
- Validate `AssignmentMode` and non-negative prices before hitting the DB; translate FK violations (23503) into `ErrCategoryNotFound`/`ErrServiceNotFound`.
- The appliance store catalogue (slice C1 — `products.go`, see
  `docs/superpowers/specs/2026-08-01-appliance-store-design.md`): `CreateProductModel`/
  `UpdateProductModel`/`GetProductModel`/`ListProductModels` (admin, any sellable state) and
  `GetSellableProductModel`/`ListSellableProductModels` (customer, `is_sellable` only), plus
  `AddProductImage`/`ListProductImages`, `ReceiveStock`/`ListStock`, and `CountAvailableUnits` — the
  one exported read that exists specifically so a test can assert availability is a live count of
  `product_units` with `sold_at IS NULL`, never a cached field.

## Owns
`categories`, `skills`, `services`, `service_variants`, `question_defs`, `product_*`.

**`product_models_sellable_requires_image` is a DATABASE TRIGGER, not a Go check**
(`db/migrations/00031_product_catalogue_and_images.sql`) — it fires on every INSERT and on any
UPDATE that touches `is_sellable`, and refuses (SQLSTATE `check_violation`) unless a
`product_images` row already exists for that model. `UpdateProductModel` does NOT re-implement this
rule in Go; it only translates the trigger's refusal into `ErrProductRequiresImage`
(`isCheckViolation`, `storage.IsSQLState(err, "23514")`). Putting the rule only in Go would let a
seed script or a future handler bypass it — the trigger is the one place nothing can.

**KNOWN GAP — the trigger does not watch `product_images` DELETEs.** It fires `BEFORE INSERT OR
UPDATE OF is_sellable ON product_models` only; nothing fires `AFTER DELETE ON product_images`. There
is no delete-image endpoint today (`AddProductImage`/`ListProductImages` are the only two image
operations this file has), so in practice a sellable product never loses its last image and the rule
holds. **Whoever adds a delete-image endpoint reopens the bypass**: deleting a sellable product's
only `product_images` row would leave `is_sellable = true` with zero images, and nothing in the
database would refuse it (the trigger only runs when `product_models` itself is written). Adding
that endpoint must either (a) add a second trigger — `AFTER DELETE ON product_images` — that refuses
when the deleted row was the model's last one and the model is still sellable, or (b) have the
delete handler flip `is_sellable` to false in the SAME transaction as the delete whenever it would
leave the model imageless, going back through `UpdateProductModel` (or the trigger already in place)
so the two rules cannot drift. Do not ship a delete-image endpoint that checks "at least one image
remains" only in Go — that is exactly the bypass this note exists to prevent.

## Allowed Dependencies
`money`, `storage` (+`sqlcgen`), `audit`, stdlib, `pgx`, `google/uuid`.

`audit` is deliberately NOT in the `cores-must-not-import-consumers` deny list (verified against
`.golangci.yml`, and `golangci-lint run` passes with it imported): unlike `ledger`/`ops`/etc., it
does not react to booking's own hooks or get invoked by transport — it is a pure recorder every
domain writer calls directly, inside its own transaction, the same way every write already depends
on `storage`/`sqlcgen`. `products.go`'s four writes (`CreateProductModel`/`UpdateProductModel`/
`AddProductImage`/`ReceiveStock`) each call `audit.Record(ctx, tx, ...)` inside their own
`storage.InTx`, mirroring `internal/providerops`'s standing writes and `internal/ledger`'s
`DepositOnBehalf` exactly — read one of those before changing this shape.

## Forbidden Dependencies
Any consumer (`ledger`/`notifications`/`ops`/`verification`/`reviews`/`media`) and `httpapi`/`huma`/`config`. `catalog` is a **core** — depguard `cores-must-not-import-consumers`.

## Contains
- `catalog.go` — the application service is named `Catalog` (the domain noun `Service` is a bookable service, so `catalog.Service` would collide). `New(pool)`; `Category`/`Service`/`Variant`/`Question` types; reads and writes above; `ErrServiceNotFound`, `ErrCategoryNotFound`.
- `enums.go` — `AssignmentMode` (AUTO/MANUAL) and `QuestionKind` (TEXT/SINGLE_CHOICE/PHOTO, with `RequiresOptions`). Full enum pattern + DB CHECK + drift test.
- `products.go` — the appliance store catalogue (slice C1). `ProductModel`/`ProductImage`/`ProductUnit` types; `ErrProductModelNotFound`/`ErrProductModelDuplicate`/`ErrProductRequiresImage`/`ErrSerialNumberTaken`. No new enum-backed column shipped here (`is_sellable` is a plain bool), so `internal/schema/drift_test.go` needed no new case — that test only guards TEXT-column-plus-CHECK vocabularies. `ProductModel.Images`/`AvailableUnits`/`TotalUnits` are populated by `attachImagesAndAvailability`, a batch loader (one query for every model's images, one for every model's available-unit count) shared by every LIST/GET read, the same shape `ListServices` already uses for variants.

## Examples
```go
cat := catalog.New(pool)
svc, err := cat.CreateService(ctx, catalog.NewService{
    CategoryID: categoryID, Name: "AC Service", Slug: "ac-service",
    AssignmentMode: catalog.AssignmentAuto, EstimatedMinutes: 60,
}) // FK miss → ErrCategoryNotFound
services, err := cat.ListServices(ctx) // active services + their active variants
```

## Best Practices
- Add an enum value together with its DB CHECK and the drift-test entry, in one PR.
- `ParseAssignmentMode`/`ParseQuestionKind` are the only places a raw DB string becomes a typed enum — never cast directly.
- AUTO vs MANUAL is a property of the SERVICE (repairs auto-dispatch; delivery/installation are assigned by hand) — changing it is an UPDATE, not a code change.

## Common Mistakes
- Referring to the service type as `catalog.Service` when you mean the application service (it's `catalog.Catalog`).
- Importing a consumer package for a shared type (catalog is a leaf-ward core).
- A SINGLE_CHOICE question with no options — both `RequiresOptions` and a DB CHECK reject it.
