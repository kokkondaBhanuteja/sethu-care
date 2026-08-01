-- name: UpsertPendingPayment :one
-- Create the UPI collection for a booking, or return the existing one. The ON CONFLICT no-op
-- update (payments_booking_id_unique_idx, the partial unique index that replaced booking_id's
-- plain UNIQUE in 00032_product_orders.sql — booking_id is NOT NULL on every row this query
-- writes, so the predicate always matches) makes this idempotent: a redelivered
-- booking.completed event does not create a second collection, and RETURNING still yields the
-- row either way.
INSERT INTO payments (booking_id, order_id, amount_paise, reference)
VALUES (@booking_id, @order_id, @amount_paise, @reference)
ON CONFLICT (booking_id) WHERE booking_id IS NOT NULL DO UPDATE SET amount_paise = payments.amount_paise
RETURNING id, booking_id, order_id, amount_paise, reference, status, provider_ref, created_at, captured_at;

-- name: GetPaymentByBooking :one
-- The collection for a booking, joined to the booking's parties so the caller can authorize a
-- read (the owning customer or the assigned technician may see the QR).
SELECT
  p.id, p.booking_id, p.order_id, p.amount_paise, p.reference, p.status,
  p.provider_ref, p.payment_link_url, p.created_at, p.captured_at,
  b.customer_id, b.technician_id
FROM payments p
JOIN bookings b ON b.id = p.booking_id
WHERE p.booking_id = $1;

-- name: SetPaymentLink :exec
-- Persist the provider's hosted payment-link URL for a collection (created lazily on first fetch).
UPDATE payments SET payment_link_url = @payment_link_url WHERE reference = @reference;

-- name: GetPaymentByReference :one
SELECT id, booking_id, order_id, amount_paise, reference, status, provider_ref, created_at, captured_at
FROM payments
WHERE reference = $1;

-- name: MarkPaymentCaptured :exec
-- Move a collection PENDING -> CAPTURED. The WHERE status = 'PENDING' makes a double capture a
-- no-op at the row level; the caller pairs this with the REVENUE insert in one transaction.
UPDATE payments
   SET status = 'CAPTURED', provider_ref = @provider_ref, captured_at = now()
 WHERE reference = @reference AND status = 'PENDING';

-- name: ListPendingPayments :many
-- Every UPI collection still awaiting capture, oldest first — the ops payments queue. In production
-- the PSP webhook captures these; the console lets an admin confirm one by hand in P1.
-- booking_id is NULL for a product order's collection (00032_product_orders.sql); order_id is
-- always present, either way, so the caller can tell the two apart.
SELECT reference, booking_id, order_id, amount_paise, status, created_at
FROM payments
WHERE status = 'PENDING'
ORDER BY created_at;

-- name: GetOrderCustomer :one
-- The paying customer for a payment whose collection has no booking (a product order) — the
-- REVENUE ledger entry needs a customer id, and orders.customer_id has carried it since 00006.
SELECT customer_id FROM orders WHERE id = $1;

-- name: UpsertOrderPayment :one
-- Open (or return the existing) UPI collection for a PRODUCT order — booking_id is explicitly
-- NULL, and the ON CONFLICT target is payments_order_id_unique_idx (the partial unique index
-- that makes this idempotent for booking-less collections, mirroring UpsertPendingPayment's own
-- booking_id-keyed idempotency above).
INSERT INTO payments (booking_id, order_id, amount_paise, reference)
VALUES (NULL, @order_id, @amount_paise, @reference)
ON CONFLICT (order_id) WHERE booking_id IS NULL DO UPDATE SET amount_paise = payments.amount_paise
RETURNING id, booking_id, order_id, amount_paise, reference, status, provider_ref, created_at, captured_at;

-- name: GetPaymentByOrder :one
-- The collection for a PRODUCT order (booking_id IS NULL), joined to the order's own customer so
-- the caller can authorize a read to the order's owner — the product-order equivalent of
-- GetPaymentByBooking above.
SELECT
  p.id, p.booking_id, p.order_id, p.amount_paise, p.reference, p.status,
  p.provider_ref, p.payment_link_url, p.created_at, p.captured_at,
  o.customer_id
FROM payments p
JOIN orders o ON o.id = p.order_id
WHERE p.order_id = $1 AND p.booking_id IS NULL;
