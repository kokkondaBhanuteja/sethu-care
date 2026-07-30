-- name: GetUserByPhone :one
SELECT id, phone, name, role, is_active
  FROM users
 WHERE phone = $1;

-- name: GetUserByID :one
-- The session refresh read. It returns `role` and `is_active` because a refresh must NOT simply
-- re-sign whatever the presented token claimed: a user demoted or deactivated since they logged
-- in would otherwise keep renewing their old authority for as long as they kept refreshing.
SELECT id, phone, name, role, is_active
  FROM users
 WHERE id = @user_id;

-- name: CreateUser :one
INSERT INTO users (phone, name, role)
VALUES (@phone, @name, @role)
RETURNING id, phone, name, role, is_active;

-- name: InsertOtpChallenge :one
-- purpose is LOGIN here, so booking_id stays NULL — the CHECK
-- otp_challenges_purpose_matches_booking enforces exactly that.
INSERT INTO otp_challenges (purpose, phone, code_hash, expires_at, max_attempts)
VALUES (@purpose, @phone, @code_hash, @expires_at, @max_attempts)
RETURNING id;

-- name: GetLiveOtpChallenge :one
-- The most recent challenge for this phone and purpose that is still usable: not consumed,
-- not expired. Uses the partial index otp_challenges_live_idx.
SELECT id, code_hash, attempts, max_attempts
  FROM otp_challenges
 WHERE phone = $1
   AND purpose = $2
   AND consumed_at IS NULL
   AND expires_at > now()
 ORDER BY created_at DESC
 LIMIT 1;

-- name: IncrementOtpAttempts :exec
UPDATE otp_challenges
   SET attempts = attempts + 1, updated_at = now()
 WHERE id = $1;

-- name: ConsumeOtpChallenge :exec
UPDATE otp_challenges
   SET consumed_at = now(), updated_at = now()
 WHERE id = $1;

-- name: RecomputeTechnicianRating :exec
-- Recompute a technician's rating as the average of all their reviews. Idempotent — the
-- review.submitted consumer can run it as often as the event is delivered.
--
-- rating_count is recomputed alongside it because the 5.00 default makes an unrated technician
-- look perfect. The count is how a reader tells "no reviews yet" from "genuinely five stars",
-- and it is what the customer's trust card renders as "New" (00022_technician_identity.sql).
UPDATE technicians
   SET rating = COALESCE(
         (SELECT AVG(r.rating)::numeric(3, 2) FROM reviews r WHERE r.technician_id = $1), 5.00),
       rating_count =
         (SELECT count(*) FROM reviews r WHERE r.technician_id = $1),
       updated_at = now()
 WHERE user_id = $1;

-- name: CountRecentOtpChallenges :one
-- Rate-limit guard: how many challenges were issued for this phone in the last N seconds.
SELECT count(*)
  FROM otp_challenges
 WHERE phone = $1
   AND purpose = $2
   AND created_at > now() - make_interval(secs => @within_seconds);

-- name: ScrubUser :exec
-- Account deletion: anonymise the user in place (we cannot hard-delete — see migration 00012).
-- Scrubs the PII and marks the account deleted; the scrubbed phone stays unique and frees the
-- real number for re-registration.
UPDATE users
   SET name = 'Deleted user',
       phone = @scrubbed_phone,
       deleted_at = now()
 WHERE id = @id AND deleted_at IS NULL;

-- name: SetTechnicianAvailability :exec
-- The provider app's online/offline switch. Scoped to the technician's own row; when online (and
-- not on leave) they enter the dispatch pool the candidate ranking draws from.
UPDATE technicians
   SET is_online = @is_online, updated_at = now()
 WHERE user_id = @user_id;

-- name: UpdateTechnicianLocation :exec
-- The technician's live location ping (sent while travelling to a job). Scoped to their own row.
UPDATE technicians
   SET last_lat = @lat, last_lng = @lng, last_location_at = now(), updated_at = now()
 WHERE user_id = @user_id;

-- name: GetTechnicianLocationForBooking :one
-- The assigned technician's last-known location for a booking, for the customer's live map.
SELECT t.last_lat, t.last_lng, t.last_location_at
  FROM bookings b
  JOIN technicians t ON t.user_id = b.technician_id
 WHERE b.id = $1;

-- name: InsertTechnician :exec
-- The workforce half of provisioning a technician (identity.ProvisionTechnician): the user
-- row (role TECHNICIAN) is created by CreateUser in the same transaction; the composite FK
-- proves the pairing.
INSERT INTO technicians (user_id, city)
VALUES (@user_id, @city);
