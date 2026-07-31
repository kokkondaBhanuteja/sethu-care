-- +goose Up
-- Device tokens for push. One row per (user, device); the token IS the identity of the device, so
-- it is the unique key rather than a (user, platform) pair - reinstalling mints a new token and
-- must not overwrite the working one on the user's other handset.
CREATE TABLE device_tokens (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id     UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    platform    TEXT NOT NULL CHECK (platform IN ('ios', 'android', 'web')),
    token       TEXT NOT NULL UNIQUE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- The send path reads every live token for one user, on every dispatch.
CREATE INDEX device_tokens_user_idx ON device_tokens (user_id);

-- +goose Down
DROP TABLE device_tokens;
