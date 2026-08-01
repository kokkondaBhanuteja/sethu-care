-- The appliance store, slice C3: fulfilment — claim the serial, stamp the warranty, book the
-- install. docs/superpowers/specs/2026-08-01-appliance-store-design.md.
--
-- Two additions, both small on purpose — the correctness this slice needs (never sell a
-- product_unit twice) is already structural in 00005's schema (sold_at/owner_user_id CHECK,
-- serial_number UNIQUE); nothing here changes that guarantee, it only makes claiming efficient
-- and gives a quantity-N order line somewhere to record EVERY serial it claimed.

-- +goose Up

-- The claim query (internal/catalog.ClaimUnits) is `SELECT ... WHERE product_model_id = $1 AND
-- sold_at IS NULL ... FOR UPDATE SKIP LOCKED LIMIT $2`, run for every payment capture on a
-- product order. Without this index it is a sequential scan of the whole unit table for that
-- model on every sale — fine at seed-data volume, not once a popular model has thousands of
-- units. Partial (WHERE sold_at IS NULL) so the index stays small forever: a sold unit drops out
-- of it the instant it is claimed, and it never needs to hold the units that will never be
-- queried this way again.
CREATE INDEX product_units_unsold_idx ON product_units (product_model_id) WHERE sold_at IS NULL;

-- order_items has UNIQUE(order_id, product_model_id) (00032) — ONE row per model per order,
-- carrying a quantity that can be > 1, but only ONE product_unit_id column. That is enough for
-- "the specific serial this line will own" when quantity is 1, and not enough when a customer
-- buys three of the same washing machine in one order: three DIFFERENT serials must each be
-- recorded against that one line, and a single nullable FK column can hold only one.
--
-- order_item_units is the bridge: one row per claimed serial, however many a line claims.
-- UNIQUE(product_unit_id) is not redundant with product_units' own sold_at/owner_user_id CHECK —
-- it is the same "never sold twice" invariant enforced a second time, at the join, so a bug in
-- the claim query that somehow tried to link one serial to two order lines fails loudly here
-- too, structurally, rather than silently producing two receipts for one appliance.
CREATE TABLE order_item_units (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_item_id   UUID NOT NULL REFERENCES order_items (id)   ON DELETE RESTRICT,
    product_unit_id UUID NOT NULL REFERENCES product_units (id) ON DELETE RESTRICT,

    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT order_item_units_unit_unique UNIQUE (product_unit_id)
);

CREATE INDEX order_item_units_item_idx ON order_item_units (order_item_id);

-- +goose Down
DROP TABLE IF EXISTS order_item_units;
DROP INDEX IF EXISTS product_units_unsold_idx;
