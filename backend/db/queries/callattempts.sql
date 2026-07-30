-- name: InsertCallAttempt :one
INSERT INTO call_attempts (booking_id, actor_user_id, outcome, note, duration_seconds)
VALUES (@booking_id, @actor_user_id, @outcome, @note, @duration_seconds)
RETURNING id, booking_id, actor_user_id, outcome, note, duration_seconds, called_at;

-- name: ListCallAttempts :many
-- Every attempt on one booking, newest first — what the manual-completion screen offers the operator.
SELECT ca.id, ca.outcome, ca.note, ca.duration_seconds, ca.called_at, COALESCE(u.name, '')::text AS actor_name
  FROM call_attempts ca
  LEFT JOIN users u ON u.id = ca.actor_user_id
 WHERE ca.booking_id = @booking_id
 ORDER BY ca.called_at DESC;

-- name: CountCallAttemptsMatching :one
-- THE VALIDATION. How many of the submitted ids are real attempts ON THIS BOOKING.
--
-- The caller compares this against the number of ids it was given: anything less means at least one id
-- was invented, belonged to a different booking, or has been deleted. Without this check the evidence
-- gate accepts any string, which makes it a form field rather than a guard.
SELECT count(*)::int
  FROM call_attempts
 WHERE booking_id = @booking_id
   AND id = ANY(@ids::uuid[]);
