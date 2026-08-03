-- name: CreateProductOrder :one
-- A product order has no booking (see 00032_product_orders.sql) — kind is always PRODUCT here;
-- booking.Create's own CreateOrder leaves kind at its SERVICE default and is unaffected.
--
-- delivery_address_id is captured HERE, at checkout (00037_order_delivery_address.sql) — the
-- customer's own choice, already verified by the caller (internal/order.Service.Checkout) to
-- belong to them. It rides with the order until C3's appliance.sold consumer creates the
-- delivery-and-install booking and copies it onto bookings.address_id.
INSERT INTO orders (customer_id, total_paise, kind, delivery_address_id)
VALUES (@customer_id, @total_paise, 'PRODUCT', @delivery_address_id)
RETURNING id, customer_id, status, total_paise, kind, delivery_address_id, created_at, updated_at, version;

-- name: GetOrder :one
SELECT id, customer_id, status, total_paise, kind, delivery_address_id, created_at, updated_at, version
  FROM orders
 WHERE id = $1;

-- name: CreateOrderItem :one
-- unit_price_paise/line_total_paise are captured by the caller from the catalogue AT CHECKOUT
-- (internal/order.Service.Checkout) — this query never reads a price itself, so it can never
-- disagree with what the customer was quoted.
INSERT INTO order_items (order_id, product_model_id, quantity, unit_price_paise, line_total_paise)
VALUES (@order_id, @product_model_id, @quantity, @unit_price_paise, @line_total_paise)
RETURNING id, order_id, product_model_id, product_unit_id, quantity, unit_price_paise, line_total_paise, created_at, updated_at;

-- name: ListOrderItems :many
SELECT id, order_id, product_model_id, product_unit_id, quantity, unit_price_paise, line_total_paise, created_at, updated_at
  FROM order_items
 WHERE order_id = $1
 ORDER BY created_at;

-- name: MarkOrderPaid :exec
-- Idempotent: a redelivered/duplicate capture leaves an already-PAID order untouched. Runs
-- inside the SAME transaction as CaptureUPIPayment's REVENUE insert and payment-capture update,
-- for both a service order (booking payment) and a product order alike — "the order is paid" is
-- equally true either way, and this is the first writer orders.status has ever had.
UPDATE orders
   SET status = 'PAID', updated_at = now()
 WHERE id = @id AND status != 'PAID';

-- name: LockOrderForClaim :exec
-- C3 review IMPORTANT 1: internal/catalog.ClaimUnits' own idempotency check
-- (ListClaimedUnitsForOrder) is check-then-act, not a lock — it stops a SEQUENTIAL redelivery
-- (the ordinary case: one outbox worker, one Poll batch, one row processed at a time) but not two
-- GENUINELY CONCURRENT claims for the SAME order, which is a real state, not a hypothetical: a
-- concurrent double payment-capture race can leave TWO order.paid outbox rows for one order (see
-- internal/ledger.CaptureUPIPayment's own doc), and two outbox WORKER INSTANCES — the scaling
-- property internal/outbox's own package doc describes — could each claim one of those rows and
-- call ClaimUnits at the same instant. Without a lock, both could pass
-- ListClaimedUnitsForOrder's empty-result check before either commits, and both claim units.
--
-- `FOR UPDATE` on the order row, taken FIRST inside ClaimUnits' transaction, serialises this: the
-- second claim blocks until the first's transaction commits (or rolls back), and by the time it
-- proceeds, ListClaimedUnitsForOrder sees the first claim's rows and returns AlreadyClaimed.
SELECT id FROM orders WHERE id = @id FOR UPDATE;

-- name: MarkOrderRefunded :exec
-- Slice C3's stock-ran-out path (internal/ledger.RecordOutOfStockRefund): the customer paid for
-- a unit that no longer exists between checkout and payment capture. `WHERE status = 'PAID'`
-- guards this from ever firing on anything but the exact order that just captured — it cannot
-- regress a CANCELLED order or double-apply to one already REFUNDED. This is NOT a real Razorpay
-- refund (internal/razorpay has no refund call, see that package's own CLAUDE.md) — it only puts
-- the order in a state ops can see and must act on by hand; see RecordOutOfStockRefund's doc.
UPDATE orders
   SET status = 'REFUNDED', updated_at = now()
 WHERE id = @id AND status = 'PAID';
