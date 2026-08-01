-- The appliance store, slice C1: sellable fields on product_models, and product_images.
-- docs/superpowers/specs/2026-08-01-appliance-store-design.md.
--
-- product_models/product_units already exist (00005) and are already a correct inventory
-- model: available stock is the set of product_units with sold_at IS NULL, derived by
-- counting, never a stored counter that can drift or race. This migration adds only what
-- was missing for a browsable, sellable catalogue.

-- +goose Up

ALTER TABLE product_models
    ADD COLUMN list_price_paise BIGINT      NOT NULL DEFAULT 0     CHECK (list_price_paise >= 0),
    ADD COLUMN is_sellable      BOOLEAN     NOT NULL DEFAULT false,
    ADD COLUMN description      TEXT        NOT NULL DEFAULT '';

-- An appliance needs several angles — a customer who cannot see the back of a washing
-- machine does not buy it, so this is a table, not a single url column.
--
-- public_id, NOT a url: a Cloudinary url bakes in a transformation and an account, and both
-- change. The url is derived at render time from the cloud name
-- (media.Cloudinary.CloudName()), exactly like the signed-upload flow it mirrors
-- (internal/httpapi/photos.go).
CREATE TABLE product_images (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    product_model_id UUID NOT NULL REFERENCES product_models (id) ON DELETE CASCADE,
    public_id        TEXT NOT NULL,
    sort_order       INT  NOT NULL DEFAULT 0,

    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT product_images_public_id_unique UNIQUE (product_model_id, public_id)
);

CREATE INDEX product_images_model_idx ON product_images (product_model_id, sort_order);

-- A product with no image reads as broken on a customer's screen (blank card). This is
-- enforced HERE, as a trigger, rather than only in the admin handler or the Go service,
-- because a CHECK constraint cannot see another table and this is the one place that
-- cannot be bypassed by a future handler, a seed script, or a direct psql UPDATE — the
-- database is the sole authority, exactly like bookings.state's state machine is for
-- legality (internal/schema/drift_test.go's TestBookingStateDeliberatelyHasNoCheckConstraint
-- is the same idea in reverse: put the rule where nothing else can race past it).
-- +goose StatementBegin
CREATE FUNCTION product_models_require_image_to_sell() RETURNS TRIGGER AS $$
BEGIN
    IF NEW.is_sellable AND NOT EXISTS (
        SELECT 1 FROM product_images WHERE product_model_id = NEW.id
    ) THEN
        RAISE EXCEPTION 'product_models: % cannot be marked sellable with no product_images row', NEW.id
            USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;
-- +goose StatementEnd

-- Fires on INSERT (so is_sellable can never be set true in the same statement that creates
-- the model — there cannot be an image row yet, since it references the model's id) and on
-- any UPDATE that touches is_sellable (so flipping an existing imageless draft to sellable
-- is refused too).
CREATE TRIGGER product_models_sellable_requires_image
    BEFORE INSERT OR UPDATE OF is_sellable ON product_models
    FOR EACH ROW
    EXECUTE FUNCTION product_models_require_image_to_sell();

-- +goose Down
DROP TRIGGER IF EXISTS product_models_sellable_requires_image ON product_models;
DROP FUNCTION IF EXISTS product_models_require_image_to_sell();
DROP TABLE IF EXISTS product_images;
ALTER TABLE product_models
    DROP COLUMN IF EXISTS description,
    DROP COLUMN IF EXISTS is_sellable,
    DROP COLUMN IF EXISTS list_price_paise;
