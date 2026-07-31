-- name: RegisterDeviceToken :exec
-- Idempotent by token. A device that re-registers (app relaunch, token refresh) updates its owner
-- and touches last_seen_at rather than colliding: the same physical device can change hands
-- between technicians, and the last registration is the truthful one.
INSERT INTO device_tokens (user_id, platform, token)
VALUES ($1, $2, $3)
ON CONFLICT (token) DO UPDATE
  SET user_id = EXCLUDED.user_id,
      platform = EXCLUDED.platform,
      last_seen_at = now();

-- name: ListDeviceTokensForUser :many
SELECT token, platform FROM device_tokens WHERE user_id = $1;

-- name: DeleteDeviceToken :exec
DELETE FROM device_tokens WHERE token = $1;
