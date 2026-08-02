-- The automated dispatch engine (internal/dispatch). Read-only: dispatch owns no aggregate and
-- commands `booking.Apply` for every write, the same arrangement `internal/rescue` has.

-- name: ListSearchingBookingsForDispatch :many
-- Bookings waiting for a technician, longest-waiting first.
--
-- `searching_since` is derived the same way ops.sql's attention queue derives `surfaced_at` — the
-- most recent booking_event that put the booking into its current state. It is what the timeout
-- is measured against, and because a RESUME from ESCALATED also writes to_state = 'SEARCHING', an
-- admin-resumed booking correctly restarts its clock instead of inheriting an expired one.
--
-- `JOIN services s ... WHERE s.assignment_mode = 'AUTO'` — slice C3 review finding, not a C3
-- feature: ROADMAP §4.5 states assignment_mode is a per-SERVICE column precisely so a MANUAL
-- service (Installation category — TV/AC install, and now the appliance store's auto-created
-- delivery booking) sits in SEARCHING for a human to assign and is never picked up here. Before
-- this filter existed, NOTHING read assignment_mode at the dispatch boundary, so this worker
-- silently auto-assigned every SEARCHING booking regardless of mode — a pre-existing gap that
-- would have handed a delivery needing a vehicle and two people to whichever technician ranked
-- first, in direct contradiction of "product delivery + installation is MANUAL assignment... not
-- auto-dispatched" (the appliance store design doc, C3). Fixed here because C3 cannot honestly
-- claim MANUAL assignment while this query still scoops every MANUAL booking up regardless.
--
-- DELIBERATELY NO `FOR UPDATE SKIP LOCKED`, unlike the outbox claim. The worker calls
-- booking.Apply for each row, and Apply opens its OWN transaction to UPDATE that same row — a row
-- lock held across that call would deadlock against it. Concurrency is handled instead by pinning
-- the version we read into the transition's compare-and-swap: a worker that loses the race gets a
-- ConflictError and moves on.
--
-- C3 review minor: joined against booking_items via a LATERAL...LIMIT 1, not a plain JOIN. The
-- current invariant is one booking_items row per booking (00006's P0/P1 seam — "P3 splits
-- purchase from visit... this composes with it"), so a plain JOIN cannot duplicate rows TODAY —
-- but a plain JOIN would silently start doing so the day that invariant loosens, fanning one
-- booking into several rows here and offering it to more candidates than intended. LATERAL...
-- LIMIT 1 costs nothing while the invariant holds and stays correct if it stops holding.
SELECT
  b.id,
  b.version,
  COALESCE(
    (SELECT max(be.created_at) FROM booking_events be
      WHERE be.booking_id = b.id AND be.to_state = 'SEARCHING'),
    b.created_at
  )::timestamptz AS searching_since
FROM bookings b
JOIN LATERAL (
  SELECT service_id FROM booking_items WHERE booking_id = b.id LIMIT 1
) bi ON true
JOIN services s ON s.id = bi.service_id
WHERE b.state = 'SEARCHING'
  AND s.assignment_mode = 'AUTO'
ORDER BY searching_since
LIMIT @row_limit::int;

-- name: ListDispatchCandidates :many
-- Who may be auto-assigned to this booking, best first.
--
-- The eligibility clause is ListCandidateTechnicians' (ops.sql) verbatim — same city, online, not
-- on leave, inside their shift, under their concurrent-job limit, not admin-restricted, and
-- holding every skill the service requires.
--
-- IT IS NOT AdminAssignCandidates. That query deliberately keeps busy, off-shift and restricted
-- technicians on the list because a human is reading it and may still want them; its own comment
-- says so. Auto-assigning from it would hand work to a suspended technician, or one at 2am
-- outside their shift, with nobody in the loop to notice. The two lists answer different
-- questions and must not be conflated.
--
-- What it borrows from AdminAssignCandidates is the PostGIS distance join, so the nearest
-- eligible technician wins. Note the honest limit: technicians.last_lat/last_lng are written only
-- by POST /me/location, which needs a technician session, so in slice 1 they are NULL for
-- everyone and every candidate sorts at the 1e12 sentinel. Acceptance rate is likewise a constant
-- 1.0000 (nothing writes it without an offer engine) and rating defaults to 5.00 — so in practice
-- ranking today falls through to the final tiebreaker.
--
-- THE TIEBREAKER IS LOAD-BEARING. With every ranking signal inert, every candidate ties, and
-- without a total order Postgres may return a different row first on each execution. Ordering by
-- user_id last makes the choice deterministic, so two workers racing the same booking pick the
-- SAME technician and exactly one wins the version CAS — instead of needlessly trying two.
WITH job AS (
  SELECT bi.service_id, a.city, a.geog,
         (EXTRACT(HOUR   FROM COALESCE(b.scheduled_for, now()) AT TIME ZONE 'Asia/Kolkata') * 60
        + EXTRACT(MINUTE FROM COALESCE(b.scheduled_for, now()) AT TIME ZONE 'Asia/Kolkata'))::int AS job_minute
  FROM bookings b
  JOIN booking_items bi ON bi.booking_id = b.id
  JOIN addresses a      ON a.id = b.address_id
  WHERE b.id = @booking_id
),
active_jobs AS (
  SELECT technician_id, count(*) AS count
  FROM bookings
  WHERE technician_id IS NOT NULL
    AND state IN ('ASSIGNED', 'EN_ROUTE', 'ARRIVED', 'IN_PROGRESS', 'AWAITING_COMPLETION')
  GROUP BY technician_id
)
SELECT
  t.user_id,
  u.name,
  COALESCE(located.metres, 1e12)::float8 AS distance_metres
FROM technicians t
JOIN users u ON u.id = t.user_id
JOIN job     ON job.city = t.city
LEFT JOIN active_jobs aj ON aj.technician_id = t.user_id
LEFT JOIN LATERAL (
  SELECT ST_Distance(job.geog, ST_MakePoint(t.last_lng, t.last_lat)::geography) AS metres
  WHERE t.last_lat IS NOT NULL AND t.last_lng IS NOT NULL
) located ON true
WHERE t.is_online
  AND NOT t.on_leave
  AND job.job_minute BETWEEN t.shift_start_minute AND t.shift_end_minute
  AND COALESCE(aj.count, 0) < t.max_concurrent_jobs
  AND NOT EXISTS (
    SELECT 1
    FROM provider_admin_states pas
    WHERE pas.technician_id = t.user_id
      AND (pas.standing = 'BLOCKED'
           OR (pas.standing = 'SUSPENDED' AND pas.suspended_until > now()))
  )
  AND NOT EXISTS (
    SELECT 1
    FROM service_required_skills srs
    WHERE srs.service_id = job.service_id
      AND srs.skill_id NOT IN (
        SELECT ts.skill_id FROM technician_skills ts WHERE ts.technician_id = t.user_id
      )
  )
ORDER BY COALESCE(located.metres, 1e12) ASC,
         t.acceptance_rate DESC,
         t.rating DESC,
         t.user_id
LIMIT @row_limit::int;
