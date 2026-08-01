-- name: CreateProductOrder :one
-- A product order has no booking (see 00032_product_orders.sql) — kind is always PRODUCT here;
-- booking.Create's own CreateOrder leaves kind at its SERVICE default and is unaffected.
INSERT INTO orders (customer_id, total_paise, kind)
VALUES (@customer_id, @total_paise, 'PRODUCT')
RETURNING id, customer_id, status, total_paise, kind, created_at, updated_at, version;

-- name: GetOrder :one
SELECT id, customer_id, status, total_paise, kind, created_at, updated_at, version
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
