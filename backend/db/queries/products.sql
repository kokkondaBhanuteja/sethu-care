-- Product models, images and units — the appliance store's catalogue (slice C1).
-- Owned by internal/catalog (see that package's CLAUDE.md: "Owns ... product_*").

-- name: CreateProductModel :one
-- is_sellable is never accepted here: the trigger would refuse true anyway (no
-- product_images row can exist for a model that does not exist yet), so the service always
-- creates a draft and flips it sellable later via UpdateProductModel, once images exist.
INSERT INTO product_models (category_id, brand, model, warranty_months, list_price_paise, description)
VALUES (@category_id, @brand, @model, @warranty_months, @list_price_paise, @description)
RETURNING id, category_id, brand, model, warranty_months, list_price_paise, is_sellable, description,
          created_at, updated_at, version;

-- name: GetProductModel :one
SELECT id, category_id, brand, model, warranty_months, list_price_paise, is_sellable, description,
       created_at, updated_at, version
  FROM product_models
 WHERE id = $1;

-- name: ListProductModels :many
-- Every model, sellable or not — the admin catalogue view.
SELECT id, category_id, brand, model, warranty_months, list_price_paise, is_sellable, description,
       created_at, updated_at, version
  FROM product_models
 ORDER BY created_at DESC;

-- name: ListSellableProductModels :many
-- The customer browse read. is_sellable is the ONLY filter — no other table is consulted to
-- decide what a customer may see.
SELECT id, category_id, brand, model, warranty_months, list_price_paise, is_sellable, description,
       created_at, updated_at, version
  FROM product_models
 WHERE is_sellable
 ORDER BY created_at DESC;

-- name: UpdateProductModel :one
-- Flipping is_sellable to true here is what the product_models_sellable_requires_image
-- trigger guards: this statement fails with a check_violation if no product_images row
-- exists yet for @id, and the service translates that into ErrProductRequiresImage.
UPDATE product_models
   SET brand            = @brand,
       model             = @model,
       warranty_months   = @warranty_months,
       list_price_paise  = @list_price_paise,
       description       = @description,
       is_sellable       = @is_sellable,
       updated_at        = now(),
       version           = version + 1
 WHERE id = @id
RETURNING id, category_id, brand, model, warranty_months, list_price_paise, is_sellable, description,
          created_at, updated_at, version;

-- name: CreateProductImage :one
INSERT INTO product_images (product_model_id, public_id, sort_order)
VALUES (@product_model_id, @public_id, @sort_order)
RETURNING id, product_model_id, public_id, sort_order, created_at;

-- name: ListProductImages :many
SELECT id, product_model_id, public_id, sort_order, created_at
  FROM product_images
 WHERE product_model_id = $1
 ORDER BY sort_order, created_at;

-- name: ListProductImagesByModels :many
-- Batch load for a browse/admin LIST read, so it costs one query rather than one per model
-- (the same shape as catalog.sql's ListActiveVariants).
SELECT id, product_model_id, public_id, sort_order, created_at
  FROM product_images
 WHERE product_model_id = ANY(@product_model_ids::uuid[])
 ORDER BY product_model_id, sort_order;

-- name: CountProductImages :one
SELECT count(*) FROM product_images WHERE product_model_id = $1;

-- name: ReceiveProductUnits :many
-- "Receiving stock" is inserting unsold, unowned units — sold_at and owner_user_id stay
-- NULL, satisfying product_units_sold_units_have_an_owner. Availability is never a counter:
-- it is the count of exactly these rows where sold_at IS NULL, always derived, never stored.
--
-- returned_at rides along LAST in the projection (always NULL for freshly received stock) purely
-- so this query keeps mapping to the WHOLE product_units row — see ListProductUnits' note below.
INSERT INTO product_units (product_model_id, serial_number)
SELECT @product_model_id, unnest(@serial_numbers::text[])
RETURNING id, product_model_id, serial_number, owner_user_id, sold_at, warranty_expires_at,
          created_at, updated_at, version, returned_at;

-- name: ListProductUnits :many
-- Every column of product_units, IN THE TABLE'S OWN ORDER, deliberately: sqlc reuses the shared
-- `ProductUnit` model instead of minting a per-query Row struct only when a projection matches the
-- table column-for-column AND position-for-position, and internal/catalog's single
-- `toProductUnit` converter is what depends on that. Slice C4's returned_at
-- (00039_appliance_returns.sql) arrived via ALTER TABLE and therefore sorts LAST, after version —
-- putting it anywhere more readable silently forks three near-identical row types.
SELECT id, product_model_id, serial_number, owner_user_id, sold_at, warranty_expires_at,
       created_at, updated_at, version, returned_at
  FROM product_units
 WHERE product_model_id = $1
 ORDER BY created_at DESC;

-- name: CountProductUnits :one
SELECT count(*) FROM product_units WHERE product_model_id = $1;

-- name: CountAvailableProductUnits :one
-- THE availability read for one model: unsold units, counted live. Never a stock_count
-- column — selling or removing a unit changes this number with no write anywhere else.
SELECT count(*) FROM product_units WHERE product_model_id = $1 AND sold_at IS NULL;

-- name: CountAvailableProductUnitsByModel :many
-- Batch version of CountAvailableProductUnits for a LIST read (browse page, admin catalogue):
-- one query for every model's availability rather than one per row.
SELECT product_model_id, count(*) AS available
  FROM product_units
 WHERE sold_at IS NULL AND product_model_id = ANY(@product_model_ids::uuid[])
 GROUP BY product_model_id;

-- ---- fulfilment (slice C3) -----------------------------------------------------------------
-- internal/catalog.ClaimUnits — see 00034_appliance_fulfilment.sql's header for order_item_units.

-- name: ClaimUnsoldProductUnits :many
-- THE race-safe claim. FOR UPDATE SKIP LOCKED is the idiomatic Postgres work-queue read: every
-- row this call sees is locked to THIS transaction until it commits or rolls back, and a second,
-- genuinely concurrent claim for the same model simply skips the locked rows and sees only what
-- is left — never blocks, never double-picks. Fewer rows than @row_limit means fewer than that
-- many are unsold RIGHT NOW; the caller (ClaimUnits) treats that as ErrOutOfStock and rolls the
-- whole transaction back, claiming nothing rather than partially oversubscribing an order.
SELECT id, serial_number
  FROM product_units
 WHERE product_model_id = @product_model_id AND sold_at IS NULL
 ORDER BY created_at
   FOR UPDATE SKIP LOCKED
 LIMIT @row_limit::int;

-- name: MarkProductUnitSold :one
-- Stamps ownership, sale time and warranty expiry — computed ONCE, by the caller, from the
-- model's warranty_months AS IT STOOD at this instant (see product_units.warranty_expires_at's
-- own comment: this is a fact about the SALE, never recomputed later). `WHERE sold_at IS NULL`
-- is belt-and-suspenders: ClaimUnsoldProductUnits already excluded sold rows under the SAME
-- transaction's lock, so this should always match exactly one row; zero rows here would mean a
-- logic error upstream, not a real race, and the caller treats it as one.
UPDATE product_units
   SET owner_user_id       = @owner_user_id,
       sold_at              = @sold_at,
       warranty_expires_at  = @warranty_expires_at,
       updated_at           = now(),
       version              = version + 1
 WHERE id = @id AND sold_at IS NULL
RETURNING id, product_model_id, serial_number, owner_user_id, sold_at, warranty_expires_at,
          created_at, updated_at, version, returned_at;

-- name: GetOrderItemByOrderAndModel :one
-- order_items has UNIQUE(order_id, product_model_id) (00032) — at most one row, which
-- order_item_units below hangs every claimed serial for that line off of.
SELECT id, order_id, product_model_id, quantity
  FROM order_items
 WHERE order_id = @order_id AND product_model_id = @product_model_id;

-- name: InsertOrderItemUnit :exec
INSERT INTO order_item_units (order_item_id, product_unit_id)
VALUES (@order_item_id, @product_unit_id);

-- name: ListClaimedUnitsForOrder :many
-- Every serial already claimed for this order, across every line. Empty means "never claimed
-- yet"; non-empty means a PRIOR call to ClaimUnits for this order already committed — since that
-- call is all-or-nothing across the whole order (see ClaimUnits' own doc), ANY row here implies
-- EVERY line was fully claimed, so this alone is the whole idempotency check a redelivered
-- order.paid event needs: no per-line bookkeeping, no partial-claim state to reconcile.
SELECT oiu.product_unit_id, oi.product_model_id, pu.serial_number, pu.warranty_expires_at
  FROM order_item_units oiu
  JOIN order_items oi   ON oi.id = oiu.order_item_id
  JOIN product_units pu ON pu.id = oiu.product_unit_id
 WHERE oi.order_id = @order_id;
