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
- **Fulfilment (slice C3 — `fulfilment.go`)**: `ClaimUnits(ctx, ClaimInput{OrderID, CustomerID,
  Lines})` is the correctness-critical core the design doc calls out by name — "a unit must never
  be sold twice." For every line, in ONE `storage.InTx`: `ClaimUnsoldProductUnits` (`SELECT ...
  WHERE product_model_id = $1 AND sold_at IS NULL ... FOR UPDATE SKIP LOCKED LIMIT $2`) claims
  candidate rows, `MarkProductUnitSold` stamps `owner_user_id`/`sold_at`/`warranty_expires_at`
  (computed ONCE from `product_models.warranty_months` as read inside THIS transaction, using
  `istZone` — a local `time.FixedZone(+05:30)` mirroring `internal/booking/hours.go`'s
  `istOffset`, not `time.LoadLocation` — never recomputed later), `InsertOrderItemUnit` links the
  serial to its `order_items` row via the `order_item_units` bridge table
  (`00034_appliance_fulfilment.sql` — needed because `order_items.product_unit_id` is a single
  nullable column but `quantity` can be > 1), and an `appliance.sold` outbox event is written per
  claimed unit. Fewer unsold rows than requested for ANY line → `ErrOutOfStock`, and the WHOLE
  transaction rolls back — never a half-claimed order. **Race-safety is `FOR UPDATE SKIP LOCKED`,
  not a unique-index-plus-savepoint dance** (contrast `internal/ledger.CaptureUPIPayment`'s REVENUE
  race): a genuinely concurrent claim for the same model simply never sees a row this transaction
  has already locked, so there is no conflict to catch after the fact. **Idempotency** is one check
  (`ListClaimedUnitsForOrder`): since the claim is all-or-nothing across the whole order, ANY
  existing `order_item_units` row for it means every line was already fully claimed — a redelivered
  `order.paid` (`internal/topics`) claims nothing a second time, `AlreadyClaimed` on the result says
  so. `GetActiveVariantForServiceSlug(ctx, slug)` resolves the delivery-and-install booking's
  variant by the seed's service slug (`internal/app`'s `appliance.sold` consumer), never a
  hardcoded id. `ClaimUnits` reads `order_items` (owned by `internal/order`) via raw `sqlcgen`
  directly, the same "no Go-package import needed for one query" precedent
  `internal/ledger`'s `GetOrderCustomer` already established — see `internal/order`'s own CLAUDE.md.

- **`product_units.returned_at` (slice C4 — owned by `internal/returns`, but it changes what this
  package's queries mean)**: `00039_appliance_returns.sql` adds the column and
  `internal/returns.Service.Collect` is the only writer. **A returned unit keeps its `sold_at`,
  `owner_user_id` and `warranty_expires_at`** — which is precisely what keeps it OUT of
  `ClaimUnsoldProductUnits` (`sold_at IS NULL`), for free, with no change to any claim query.
  **Do not "release" a returned unit back to sellable stock.** Clearing `sold_at` makes that
  serial one of the OLDEST unsold rows of its model and therefore the very next one claimed
  (`00036` orders by `created_at`), and `order_item_units_unit_unique` (`00034`) then refuses to
  link it to a second order line — a failure `fulfilment.go` wraps as a GENERIC error, not
  `ErrOutOfStock`, so the claim rolls back down a path that never reaches
  `ledger.RecordOutOfStockRefund`. One return would poison that model indefinitely.
  `internal/returns`' `TestReturnedUnitIsNotClaimedByTheNextBuyer` pins this.
  Warranty entitlement now reads `warranty_expires_at > now() AND returned_at IS NULL AND
  owner_user_id = <the claimant>` — nothing checks the ownership clause today.
  `ProductUnit` (the Go type) deliberately does NOT expose `returned_at` yet: no read path needs
  it, and adding a field to it would ripple into `api/openapi.yaml` and the generated client.

## Owns
`categories`, `skills`, `services`, `service_variants`, `question_defs`, `product_*`,
`order_item_units` (slice C3 — the claim's own bridge table; see Responsibilities above).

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
`money`, `storage` (+`sqlcgen`), `audit`, `topics` (a pure leaf — `fulfilment.go` writes
`appliance.sold` through the same transactional outbox every other domain event uses), stdlib,
`pgx`, `google/uuid`.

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
- `fulfilment.go` — slice C3 (see Responsibilities above). `ClaimLine`/`ClaimInput`/`ClaimedUnit`/`ClaimResult`; `ClaimUnits`; `GetActiveVariantForServiceSlug`; `ErrOutOfStock`; the unexported `istZone`.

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
