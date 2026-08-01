-- The appliance store, slice C2: cart, checkout, payment.
-- docs/superpowers/specs/2026-08-01-appliance-store-design.md.
--
-- THE SEAM. orders/payments were built one-order-one-booking (00006/00011): booking.Create
-- writes both, and payments.booking_id was NOT NULL UNIQUE. A product order has no booking at
-- all, so that assumption has to give. Two changes, not a rewrite:
--
--   1. orders.kind (SERVICE default / PRODUCT) is how a product order is told apart from a
--      service order — an explicit, CHECKed fact on the row, not an inference from "does a
--      bookings row happen to reference this order_id". booking.Create never sets it, so
--      every order that exists today is SERVICE, unchanged.
--   2. payments.booking_id becomes NULLABLE. The old UNIQUE(booking_id) — "one collection per
--      booking" — is kept as a PARTIAL unique index so booking payments cannot regress; a new
--      partial unique index on order_id enforces the equivalent "one collection per order" for
--      the booking-less product-order side. Every existing row already has both booking_id and
--      order_id set, so both new indexes are satisfied by the current data without a backfill.
--
-- internal/ledger.CaptureUPIPayment (the money-moved moment, and the webhook's own capture
-- call) already only reads payment.BookingID to look up the paying customer's id for the
-- REVENUE row — when it is absent, that id comes from orders.customer_id instead, which was
-- always there. No other part of the booking payment flow changes.

-- +goose Up

ALTER TABLE orders
    ADD COLUMN kind TEXT NOT NULL DEFAULT 'SERVICE' CHECK (kind IN ('SERVICE', 'PRODUCT'));

-- order_items — a product order's lines (a service order's one line stays booking_items,
-- unchanged; these two never mix, see design doc "What this is NOT").
--
-- product_unit_id is NULLABLE and STAYS NULL for the whole of C2: it is the specific serial
-- this line will own, and nothing may be claimed before payment captures (C3's job — see
-- ROADMAP and the design doc's slice split). unit_price_paise/line_total_paise are captured
-- from the catalogue AT CHECKOUT and never re-read afterwards — a customer pays what they were
-- shown even if the list price changes an hour later (product_models.list_price_paise keeps
-- moving; this row does not).
CREATE TABLE order_items (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id         UUID NOT NULL REFERENCES orders (id)         ON DELETE RESTRICT,
    product_model_id UUID NOT NULL REFERENCES product_models (id) ON DELETE RESTRICT,
    product_unit_id  UUID          REFERENCES product_units (id)  ON DELETE RESTRICT,

    quantity         INT    NOT NULL CHECK (quantity > 0),
    unit_price_paise BIGINT NOT NULL CHECK (unit_price_paise >= 0),
    line_total_paise BIGINT NOT NULL CHECK (line_total_paise >= 0),

    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX order_items_order_idx ON order_items (order_id);

-- One line per product per order — a checkout retry (the customer double-taps "pay") must not
-- fan a single cart line into two rows; the order service's insert is written to be safe under
-- ON CONFLICT DO NOTHING against this index.
CREATE UNIQUE INDEX order_items_order_model_idx ON order_items (order_id, product_model_id);

-- ---- the seam in payments -------------------------------------------------------------------

ALTER TABLE payments ALTER COLUMN booking_id DROP NOT NULL;
ALTER TABLE payments DROP CONSTRAINT payments_booking_id_key;

-- Preserves the exact old guarantee ("one collection per booking") for every row that has one.
CREATE UNIQUE INDEX payments_booking_id_unique_idx ON payments (booking_id) WHERE booking_id IS NOT NULL;

-- The equivalent guarantee for a product order: one collection per order, for the rows that
-- have NO booking (a booking-carrying order_id is already covered by the index above, via the
-- 1:1 order<->booking invariant 00006 enforces — this partial index only needs to hold where
-- that invariant does not apply).
CREATE UNIQUE INDEX payments_order_id_unique_idx ON payments (order_id) WHERE booking_id IS NULL;

-- +goose Down

DROP INDEX IF EXISTS payments_order_id_unique_idx;
DROP INDEX IF EXISTS payments_booking_id_unique_idx;
ALTER TABLE payments ADD CONSTRAINT payments_booking_id_key UNIQUE (booking_id);
ALTER TABLE payments ALTER COLUMN booking_id SET NOT NULL;

DROP TABLE IF EXISTS order_items;

ALTER TABLE orders DROP COLUMN kind;
