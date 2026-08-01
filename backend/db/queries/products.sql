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
INSERT INTO product_units (product_model_id, serial_number)
SELECT @product_model_id, unnest(@serial_numbers::text[])
RETURNING id, product_model_id, serial_number, owner_user_id, sold_at, warranty_expires_at,
          created_at, updated_at, version;

-- name: ListProductUnits :many
SELECT id, product_model_id, serial_number, owner_user_id, sold_at, warranty_expires_at,
       created_at, updated_at, version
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
