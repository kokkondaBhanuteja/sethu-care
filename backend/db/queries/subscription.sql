-- name: ListActiveSubscriptionPlans :many
-- The catalogue ops grants from (admin console's plan picker). A retired plan (is_active =
-- FALSE) is excluded going forward — existing grants keep resolving through their own
-- customer_subscriptions snapshot regardless, so retiring a plan never touches a live member.
SELECT id, name, discount_bps, duration_days
FROM subscription_plans
WHERE is_active
ORDER BY discount_bps ASC, name ASC;

-- name: GetSubscriptionPlan :one
-- Read one plan by id, for the Grant write to snapshot discount_bps/duration_days from. The
-- service checks is_active itself (a retired plan is a 404 for a NEW grant, same as a plan
-- that never existed) rather than filtering it here, so the error message can tell the two
-- apart if that is ever useful.
SELECT id, name, discount_bps, duration_days, is_active
FROM subscription_plans
WHERE id = @plan_id;

-- name: InsertCustomerSubscription :one
-- The grant write. discount_bps/ends_at are the CALLER's snapshot (copied from the plan by
-- internal/subscription's Grant, at the instant of granting) — never re-derived here. A second
-- concurrent ACTIVE grant for the same customer fails on customer_subscriptions_one_active_idx
-- (23505 unique_violation), which the service translates into ErrAlreadyActive (a clean 409)
-- rather than a 500 — see Grant's own comment.
INSERT INTO customer_subscriptions
    (customer_id, plan_id, discount_bps, starts_at, ends_at, granted_by, note)
VALUES (@customer_id, @plan_id, @discount_bps, now(), @ends_at, @granted_by, @note)
RETURNING id, version, starts_at, ends_at;

-- name: RevokeCustomerSubscription :one
-- THE COMPARE-AND-SWAP for a revoke, mirroring UpsertProviderStanding/UpsertCustomerStanding:
-- zero rows means the version the operator read is stale — another admin (or a re-grant) moved
-- the record since — and the service turns that into the 409 the console renders.
UPDATE customer_subscriptions
SET status = 'REVOKED', note = @note, updated_at = now(), version = version + 1
WHERE id = @subscription_id AND version = @expected_version
RETURNING version;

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
