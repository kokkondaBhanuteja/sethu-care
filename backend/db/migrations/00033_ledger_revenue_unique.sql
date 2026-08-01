-- C2 review, IMPORTANT 2: CaptureUPIPayment's CompletionLedgerExists guard is a
-- check-then-insert. Sequential redeliveries (the case the gateway inbox and Idempotency-Key
-- exist for) always see the earlier row and never race. Two GENUINELY CONCURRENT captures of the
-- same reference — a real possibility with a webhook and an admin/replay-sweep confirming at the
-- same instant — can both pass the check before either commits, and both attempt to insert
-- REVENUE. That is a double credit, and it is real money, so this makes the guarantee
-- STRUCTURAL rather than probabilistic: the database refuses the second insert outright.
--
-- Applies identically to a service order's booking payment and a product order's checkout
-- payment (00032_product_orders.sql) — both book REVENUE through the exact same
-- CaptureUPIPayment code path, so one index protects both.
--
-- Safe to add now: an order has always had at most one payment (the 00006 1:1 order/booking
-- invariant for a service order; the payments_order_id_unique_idx partial index for a product
-- order), so "at most one REVENUE row per order" already holds for every row that exists.

-- +goose Up

CREATE UNIQUE INDEX ledger_entries_one_revenue_per_order_idx
    ON ledger_entries (order_id)
    WHERE kind = 'REVENUE';

-- +goose Down

DROP INDEX IF EXISTS ledger_entries_one_revenue_per_order_idx;
