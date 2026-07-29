-- The admin console's Analytics Summary (internal/ops/analytics.go). Situational awareness, not
-- analysis: a fixed metric set over one window, each figure paired with the same window shifted
-- back so the console can show movement, plus three breakdowns.
--
-- Every query here takes the same [from, to) half-open window. The four metrics the Live dashboard
-- already computes (bookings, revenue, completion, assign latency) are NOT repeated — analytics
-- reuses ops.sql's bucket queries for those. What follows is only what analytics adds.

-- name: AnalyticsWindowTotals :one
-- The single-row aggregates for one window: cancellations against terminal outcomes, the mean
-- rating customers gave, escalations, and the completions an admin asserted rather than the
-- customer's OTP proving. Admin-verified completions are the OTP-trust guard metric (§1.7): they
-- are found by the marker the manual-completion path writes into booking_events.meta, which is the
-- same fact the booking detail reads, so the two screens can never disagree.
SELECT
  (SELECT count(*) FILTER (WHERE be.to_state = 'CANCELLED')
     FROM booking_events be
    WHERE be.created_at >= @from_time::timestamptz AND be.created_at < @to_time::timestamptz
  )::int AS cancelled,
  (SELECT count(*) FILTER (WHERE be.to_state IN ('COMPLETED', 'CANCELLED', 'FAILED'))
     FROM booking_events be
    WHERE be.created_at >= @from_time::timestamptz AND be.created_at < @to_time::timestamptz
  )::int AS terminal,
  (SELECT count(*)
     FROM booking_events be
    WHERE be.to_state = 'ESCALATED'
      AND be.created_at >= @from_time::timestamptz AND be.created_at < @to_time::timestamptz
  )::int AS escalations,
  (SELECT count(*)
     FROM booking_events be
    WHERE be.to_state = 'COMPLETED'
      AND (be.meta -> 'manual_completion' ->> 'admin_verified')::boolean IS TRUE
      AND be.created_at >= @from_time::timestamptz AND be.created_at < @to_time::timestamptz
  )::int AS admin_verified_completions,
  (SELECT COALESCE(avg(r.rating), 0)
     FROM reviews r
    WHERE r.created_at >= @from_time::timestamptz AND r.created_at < @to_time::timestamptz
  )::float8 AS avg_rating,
  -- Providers who actually worked in the window — the honest reading of "active". A technician
  -- who was merely online and took nothing is not what the number is asked to mean.
  (SELECT count(DISTINCT b.technician_id)
     FROM bookings b
    WHERE b.technician_id IS NOT NULL
      AND b.created_at >= @from_time::timestamptz AND b.created_at < @to_time::timestamptz
  )::int AS active_providers,
  -- Mean time from a CRITICAL alert being raised to an admin acknowledging it.
  (SELECT COALESCE(avg(EXTRACT(EPOCH FROM (a.acknowledged_at - a.created_at)) * 1000), 0)
     FROM alerts a
    WHERE a.severity = 'CRITICAL'
      AND a.acknowledged_at IS NOT NULL
      AND a.created_at >= @from_time::timestamptz AND a.created_at < @to_time::timestamptz
  )::float8 AS avg_ack_ms;

-- name: AnalyticsTopServices :many
-- The TOP SERVICES bar rows: how many jobs each service took in the window, busiest first.
-- The service reaches a booking through booking_items (P0/P1 holds one item per visit). The joins
-- are LEFT so a booking with no item yet is still counted, under 'Unknown' rather than vanishing.
SELECT
  COALESCE(s.name, 'Unknown')::text AS service_name,
  count(*)::int AS jobs
FROM bookings b
LEFT JOIN booking_items bi ON bi.booking_id = b.id
LEFT JOIN services      s  ON s.id = bi.service_id
WHERE b.created_at >= @from_time::timestamptz AND b.created_at < @to_time::timestamptz
GROUP BY 1
ORDER BY jobs DESC, service_name
LIMIT @row_limit::int;

-- name: AnalyticsCancellationReasons :many
-- The CANCELLATION REASONS rows. The reason lives in the meta object the CANCEL transition
-- records (internal/rescue: meta -> 'cancel' ->> 'reason_code'); a cancellation with no recorded
-- reason — anything cancelled outside the rescue flow — is grouped honestly as 'unspecified'
-- rather than dropped, because a silently smaller total would misstate the cancellation picture.
SELECT
  COALESCE(NULLIF(be.meta -> 'cancel' ->> 'reason_code', ''), 'unspecified')::text AS reason_code,
  count(*)::int AS occurrences
FROM booking_events be
WHERE be.to_state = 'CANCELLED'
  AND be.created_at >= @from_time::timestamptz AND be.created_at < @to_time::timestamptz
GROUP BY 1
ORDER BY occurrences DESC, reason_code
LIMIT @row_limit::int;

-- name: AnalyticsZonePerformance :many
-- The ZONE PERFORMANCE rows. A booking's zone is its address's city — the same field the roster
-- calls a provider's zone — so supply and demand are read on one vocabulary. Completion is
-- measured over TERMINAL bookings only: counting jobs still in flight as incomplete would make
-- every busy zone look like it was failing.
SELECT
  a.city::text AS zone,
  count(*)::int AS jobs,
  (count(*) FILTER (WHERE b.state = 'COMPLETED'))::int AS completed,
  (count(*) FILTER (WHERE b.state IN ('COMPLETED', 'CANCELLED', 'FAILED')))::int AS terminal
FROM bookings b
JOIN addresses a ON a.id = b.address_id
WHERE b.created_at >= @from_time::timestamptz AND b.created_at < @to_time::timestamptz
GROUP BY 1
ORDER BY jobs DESC, zone
LIMIT @row_limit::int;
