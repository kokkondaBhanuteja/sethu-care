-- The admin console's demand surface (internal/customerops): the customer lookup read model,
-- the profile aggregates, and the block write.
--
-- The customer STATUS is derived, never stored on `users`: a BLOCKED row in
-- customer_admin_states -> blocked, anything else (including no row at all) -> active.
-- `users.is_active` is deliberately not consulted — that flag gates LOGIN, and a blocked
-- customer must still be able to sign in to see the bookings they already have.
--
-- Money attributes to a customer through ledger_entries.customer_id: REVENUE rows are lifetime
-- value, CREDIT_ISSUED rows are refunds and apologies. Both are read-only here — customerops
-- reads the ledger's table for the console's aggregates and never writes money.

-- name: AdminListCustomers :many
-- The lookup result set. Search matches name or phone; an empty query returns the most recent
-- customers so the screen has something to show. Keyset on (name, id) with the caller's
-- limit+1 peek deciding whether a next page exists.
SELECT
  u.id,
  u.name,
  u.phone,
  u.created_at AS joined_at,
  COALESCE(st.standing, 'ACTIVE')::text AS standing,
  COALESCE(booking_stats.total, 0)::int          AS total_bookings,
  COALESCE(booking_stats.cancelled, 0)::int      AS cancelled_bookings,
  booking_stats.last_booking_at::timestamptz     AS last_booking_at,
  COALESCE(money_stats.lifetime_paise, 0)::bigint AS lifetime_value_paise
FROM users u
LEFT JOIN customer_admin_states st ON st.customer_id = u.id
LEFT JOIN LATERAL (
  SELECT count(*) AS total,
         count(*) FILTER (WHERE b.state = 'CANCELLED') AS cancelled,
         max(b.created_at) AS last_booking_at
  FROM bookings b
  WHERE b.customer_id = u.id
) booking_stats ON true
LEFT JOIN LATERAL (
  SELECT SUM(le.amount_paise) AS lifetime_paise
  FROM ledger_entries le
  WHERE le.customer_id = u.id AND le.kind = 'REVENUE'
) money_stats ON true
WHERE u.role = 'CUSTOMER'
  AND u.deleted_at IS NULL
  AND (@search::text = '' OR u.name ILIKE '%' || @search::text || '%'
                          OR u.phone ILIKE '%' || @search::text || '%')
  AND (@after_name::text = '' OR (u.name, u.id) > (@after_name::text, @after_id::uuid))
ORDER BY u.name, u.id
LIMIT @row_limit::int;

-- name: AdminCountCustomers :one
-- The total behind the count line, under the same filter and without the keyset window.
SELECT count(*)::int AS total
FROM users u
WHERE u.role = 'CUSTOMER'
  AND u.deleted_at IS NULL
  AND (@search::text = '' OR u.name ILIKE '%' || @search::text || '%'
                          OR u.phone ILIKE '%' || @search::text || '%');

-- name: AdminGetCustomer :one
-- The profile's identity, standing and lifetime aggregates in one read. `version` is the
-- optimistic-concurrency token the console echoes back on the block; a customer with no
-- standing row is version 0.
SELECT
  u.id,
  u.name,
  u.phone,
  u.created_at AS joined_at,
  COALESCE(st.standing, 'ACTIVE')::text AS standing,
  st.reason_code,
  COALESCE(st.version, 0)::bigint AS version,
  COALESCE(booking_stats.total, 0)::int      AS total_bookings,
  COALESCE(booking_stats.completed, 0)::int  AS completed_bookings,
  COALESCE(booking_stats.cancelled, 0)::int  AS cancelled_bookings,
  booking_stats.last_booking_at::timestamptz AS last_booking_at,
  COALESCE(money_stats.lifetime_paise, 0)::bigint AS lifetime_value_paise,
  COALESCE(money_stats.refunds_paise, 0)::bigint  AS refunds_paise,
  COALESCE(review_stats.avg_rating_given, 0)::float8 AS avg_rating_given,
  COALESCE(default_address.line, '')::text AS address
FROM users u
LEFT JOIN customer_admin_states st ON st.customer_id = u.id
LEFT JOIN LATERAL (
  SELECT count(*) AS total,
         count(*) FILTER (WHERE b.state = 'COMPLETED') AS completed,
         count(*) FILTER (WHERE b.state = 'CANCELLED') AS cancelled,
         max(b.created_at) AS last_booking_at
  FROM bookings b
  WHERE b.customer_id = u.id
) booking_stats ON true
LEFT JOIN LATERAL (
  SELECT SUM(le.amount_paise) FILTER (WHERE le.kind = 'REVENUE') AS lifetime_paise,
         SUM(le.amount_paise) FILTER (WHERE le.kind = 'CREDIT_ISSUED') AS refunds_paise
  FROM ledger_entries le
  WHERE le.customer_id = u.id
) money_stats ON true
LEFT JOIN LATERAL (
  -- The mean rating this customer GAVE providers, not one they received.
  SELECT avg(r.rating) AS avg_rating_given
  FROM reviews r
  WHERE r.customer_id = u.id
) review_stats ON true
LEFT JOIN LATERAL (
  SELECT (a.line1 || CASE WHEN a.line2 = '' THEN '' ELSE ', ' || a.line2 END
          || ', ' || a.city) AS line
  FROM addresses a
  WHERE a.user_id = u.id
  ORDER BY a.is_default DESC, a.created_at
  LIMIT 1
) default_address ON true
WHERE u.id = @customer_id AND u.role = 'CUSTOMER' AND u.deleted_at IS NULL;

-- name: AdminCustomerAddresses :many
-- Every saved address, default first — the profile's Addresses aside.
SELECT a.id, a.label, a.line1, a.line2, a.city, a.is_default
FROM addresses a
WHERE a.user_id = @customer_id
ORDER BY a.is_default DESC, a.created_at;

-- name: AdminCustomerRecentBookings :many
-- The profile's booking history: newest first, enough to scan and open.
--
-- The service reaches a booking through booking_items (P0/P1 holds one item per visit), and the
-- joins are LEFT: a booking whose item has not been written yet still belongs in the customer's
-- history, and dropping it would understate the very count the stats block reports.
SELECT
  b.id,
  b.state,
  b.scheduled_for,
  COALESCE(s.name, '')::text AS service_name,
  b.quoted_total_paise AS amount_paise
FROM bookings b
LEFT JOIN booking_items bi ON bi.booking_id = b.id
LEFT JOIN services      s  ON s.id = bi.service_id
WHERE b.customer_id = @customer_id
ORDER BY b.created_at DESC
LIMIT @row_limit::int;

-- name: GetCustomerStandingVersion :one
-- The optimistic-concurrency read for the block write. No row means ACTIVE at version 0 (the
-- service treats ErrNoRows that way).
SELECT standing, version
FROM customer_admin_states
WHERE customer_id = @customer_id;

-- name: UpsertCustomerStanding :one
-- THE COMPARE-AND-SWAP for a standing change. A first-ever write inserts at version 1 (the
-- service has already verified the expected version was 0, inside the same transaction); a later
-- write only lands when the version still matches — zero rows means another admin got there
-- first, which the service turns into the 409 the console renders.
INSERT INTO customer_admin_states AS cas
    (customer_id, standing, reason_code, note, decided_by, decided_at)
VALUES (@customer_id, @standing, sqlc.narg('reason_code'), @note, @decided_by, now())
ON CONFLICT (customer_id) DO UPDATE
   SET standing    = EXCLUDED.standing,
       reason_code = EXCLUDED.reason_code,
       note        = EXCLUDED.note,
       decided_by  = EXCLUDED.decided_by,
       decided_at  = now(),
       updated_at  = now(),
       version     = cas.version + 1
 WHERE cas.version = @expected_version
RETURNING version;

-- name: CustomerExists :one
-- Pre-check so a block against an unknown id is a clean 404 rather than a leaked FK error.
SELECT EXISTS (
  SELECT 1 FROM users
  WHERE id = @customer_id AND role = 'CUSTOMER' AND deleted_at IS NULL
) AS exists;
