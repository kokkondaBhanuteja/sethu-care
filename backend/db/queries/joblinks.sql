-- The technician's per-job SMS credential (internal/joblink).

-- name: InsertJobLink :exec
INSERT INTO job_links (booking_id, technician_id, token_hash, expires_at)
VALUES (@booking_id, @technician_id, @token_hash, @expires_at);

-- name: FindLiveJobLinkForBooking :one
-- Is there already a live link for this booking, and whose is it? Drives the issue path's
-- idempotency: the outbox delivers booking.assigned at least once, and a redelivery must not mint
-- a second token or send a second SMS.
SELECT id, technician_id
FROM job_links
WHERE booking_id = @booking_id AND revoked_at IS NULL;

-- name: RevokeLiveJobLinksForBooking :execrows
-- Kill the live link for a booking. Called when the job is reassigned, so the previous
-- technician's SMS stops working AND the one-live-per-booking index frees up for the new one.
UPDATE job_links
   SET revoked_at = now()
 WHERE booking_id = @booking_id AND revoked_at IS NULL;

-- name: ResolveJobLink :one
-- Everything the auth path needs in one read: the grant itself, plus the booking's CURRENT
-- technician and state so the caller can decide whether the link still speaks for this job.
--
-- The technician comparison is the important one — it is what makes an admin reassignment
-- self-enforcing rather than something the rescue flow has to remember to clean up.
SELECT
  jl.booking_id,
  jl.technician_id,
  jl.expires_at,
  jl.revoked_at,
  b.technician_id AS booking_technician_id,
  b.state         AS booking_state
FROM job_links jl
JOIN bookings b ON b.id = jl.booking_id
WHERE jl.token_hash = @token_hash;

-- name: TouchJobLink :exec
-- Records that the link was used. Diagnostic only — a technician support call ("my link doesn't
-- work") is far easier to answer when you can see whether it was ever opened.
UPDATE job_links SET last_used_at = now() WHERE token_hash = @token_hash;
