-- The appliance store, slice C4: returns and refunds (00039_appliance_returns.sql,
-- docs/superpowers/specs/2026-08-03-appliance-returns-design.md). internal/returns is the only
-- Go package that runs these.

-- name: CreateOrderReturn :one
-- Opens a return in REQUESTED. refund_amount_paise is captured HERE, from the order's total, and
-- never re-read afterwards (see the table's own comment) — the amount the customer is promised
-- must not move because something else did.
--
-- order_returns_one_open_per_order refuses a second LIVE return for the same order with a unique
-- violation, which internal/returns translates into ErrReturnAlreadyOpen. That is the structural
-- guarantee; there is deliberately no check-then-insert in Go in front of it.
INSERT INTO order_returns (order_id, status, reason_code, notes, refund_amount_paise, opened_by_user_id)
VALUES (@order_id, 'REQUESTED', @reason_code, @notes, @refund_amount_paise, @opened_by_user_id)
RETURNING id, order_id, status, reason_code, notes, refund_amount_paise, opened_by_user_id,
          decided_by_user_id, pickup_booking_id, refund_provider_reference, refund_paid_at,
          created_at, updated_at, version;

-- name: GetOrderReturn :one
SELECT id, order_id, status, reason_code, notes, refund_amount_paise, opened_by_user_id,
       decided_by_user_id, pickup_booking_id, refund_provider_reference, refund_paid_at,
       created_at, updated_at, version
  FROM order_returns
 WHERE id = @id;

-- name: LockOrderForReturn :one
-- THE FIRST STATEMENT of every return transaction that moves data, and the reason this query
-- exists separately from GetOrderReturn: a return and a CLAIM must serialise on the SAME object.
-- internal/catalog.ClaimUnits takes `SELECT id FROM orders ... FOR UPDATE` (LockOrderForClaim) as
-- ITS first statement, so taking the same row lock here means a return can never interleave with
-- a redelivered order.paid claiming units for the very order being returned.
--
-- `FOR UPDATE OF orders` locks the ORDER row only, never the order_returns row — the return row's
-- own lock is taken immediately afterwards by GetOrderReturnForUpdate. Keeping the two locks in
-- that fixed order (orders, then order_returns) in EVERY transaction here is what makes deadlock
-- between two concurrent return transactions impossible.
SELECT orders.id, orders.customer_id, orders.status, orders.total_paise
  FROM order_returns
  JOIN orders ON orders.id = order_returns.order_id
 WHERE order_returns.id = @return_id
   FOR UPDATE OF orders;

-- name: GetOrderReturnForUpdate :one
-- The return row under `FOR UPDATE`, read AFTER LockOrderForReturn (see that query's note on lock
-- ordering). Every status check in internal/returns reads from this row, never from a value the
-- caller passed in or a row read before the lock.
SELECT id, order_id, status, reason_code, notes, refund_amount_paise, opened_by_user_id,
       decided_by_user_id, pickup_booking_id, refund_provider_reference, refund_paid_at,
       created_at, updated_at, version
  FROM order_returns
 WHERE id = @id
   FOR UPDATE;

-- name: DecideOrderReturn :one
-- The one status write shared by approve, reject, cancel and collect. Legality of the move is
-- decided in internal/returns against the FOR UPDATE'd row, not here: unlike bookings, a return
-- has six states and a handful of edges, so a second, dumber authority in SQL would say less than
-- the Go switch already does and the two would drift (the same reasoning ROADMAP §7a records for
-- bookings.state having no CHECK at all).
--
-- decided_by_user_id is COALESCE'd rather than overwritten so the system-driven APPROVED ->
-- COLLECTED step (no operator to name) cannot erase the admin who approved it.
UPDATE order_returns
   SET status             = @status,
       decided_by_user_id = COALESCE(sqlc.narg(decided_by_user_id), decided_by_user_id),
       notes              = CASE WHEN @notes::text = '' THEN notes ELSE @notes::text END,
       updated_at         = now(),
       version            = version + 1
 WHERE id = @id
RETURNING id, order_id, status, reason_code, notes, refund_amount_paise, opened_by_user_id,
          decided_by_user_id, pickup_booking_id, refund_provider_reference, refund_paid_at,
          created_at, updated_at, version;

-- name: RecordOrderReturnRefund :one
-- COLLECTED -> REFUNDED: the operator pastes the Razorpay refund id of a refund they have already
-- performed. `WHERE status = 'COLLECTED'` is a structural backstop behind the Go status check —
-- money must never be recorded as returned before the appliance was.
--
-- order_returns_provider_refund_idx makes a duplicate reference a unique violation (23505), which
-- internal/returns translates into ErrDuplicateProviderReference. Pasting one refund id onto two
-- returns is the ops typo that would otherwise record two refunds for one movement of money.
UPDATE order_returns
   SET status                    = 'REFUNDED',
       refund_provider_reference = @refund_provider_reference,
       refund_paid_at            = now(),
       decided_by_user_id        = @decided_by_user_id,
       updated_at                = now(),
       version                   = version + 1
 WHERE id = @id AND status = 'COLLECTED'
RETURNING id, order_id, status, reason_code, notes, refund_amount_paise, opened_by_user_id,
          decided_by_user_id, pickup_booking_id, refund_provider_reference, refund_paid_at,
          created_at, updated_at, version;

-- name: MarkOrderUnitsReturned :many
-- Stamps returned_at on every serial this order claimed — and NOTHING ELSE. sold_at,
-- owner_user_id and warranty_expires_at are left intact on purpose (00039's header, design §2/§3):
-- the sale genuinely happened, the unit must not re-enter the claim pool, and warranty_expires_at
-- is documented in 00005 as a fact about the SALE rather than a live entitlement flag.
--
-- `WHERE returned_at IS NULL` IS THE DOUBLE-COLLECTION GUARD, and it is a DB predicate rather
-- than a Go check on purpose: a Go check is check-then-act and cannot survive two collections
-- racing, whereas this one either stamps rows or returns none, atomically, under the row lock the
-- UPDATE itself takes. Zero rows returned means somebody already collected this order's units,
-- and internal/returns turns that into ErrAlreadyReturned.
UPDATE product_units
   SET returned_at = now(),
       updated_at  = now(),
       version     = version + 1
 WHERE returned_at IS NULL
   AND id IN (
        SELECT oiu.product_unit_id
          FROM order_item_units oiu
          JOIN order_items oi ON oi.id = oiu.order_item_id
         WHERE oi.order_id = @order_id)
RETURNING id, serial_number;
