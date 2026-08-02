-- C3 review minor: 00034's product_units_unsold_idx covers ClaimUnsoldProductUnits' WHERE clause
-- (product_model_id, sold_at IS NULL) but not its ORDER BY created_at — Postgres can use the
-- index to find the candidate rows but still has to sort them afterward. Widening the index to
-- (product_model_id, created_at) lets it satisfy the WHOLE query — filter and order — from the
-- index alone. Still partial (WHERE sold_at IS NULL), so it stays exactly as small as before.

-- +goose Up

DROP INDEX IF EXISTS product_units_unsold_idx;

CREATE INDEX product_units_unsold_idx
    ON product_units (product_model_id, created_at)
    WHERE sold_at IS NULL;

-- +goose Down

DROP INDEX IF EXISTS product_units_unsold_idx;

CREATE INDEX product_units_unsold_idx ON product_units (product_model_id) WHERE sold_at IS NULL;
