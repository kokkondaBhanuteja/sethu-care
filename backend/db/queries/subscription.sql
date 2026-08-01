-- name: GetActiveCustomerSubscription :one
-- The one row the partial unique index (customer_subscriptions_one_active_idx) guarantees is
-- unique per customer: their current ACTIVE grant, joined to its plan for display.
--
-- "ACTIVE" here is the STATUS column only — an admin has not revoked it. It says nothing about
-- whether ends_at has passed; internal/subscription's activeAt (an IST calendar-date comparison,
-- matching internal/booking/hours.go's precedent) is what decides that, in Go, so the rule lives
-- in exactly one place rather than being re-derived in SQL and in code.
SELECT
  cs.id,
  cs.customer_id,
  cs.plan_id,
  cs.discount_bps,
  cs.starts_at,
  cs.ends_at,
  cs.granted_by,
  cs.note,
  cs.status,
  cs.version,
  p.name AS plan_name
FROM customer_subscriptions cs
JOIN subscription_plans p ON p.id = cs.plan_id
WHERE cs.customer_id = $1 AND cs.status = 'ACTIVE';
