-- The technician's job link: a per-job credential delivered by SMS.
--
-- Slice 1 has no technician app. Dispatch assigns a job automatically, and the technician gets a
-- text with a link to a single page where they mark departure and arrival, capture before/after
-- photos, and finish. The token in that URL is the whole authentication — there is no login.
--
-- WHY A TABLE AND NOT A JWT. Three properties a signed token cannot give us:
--   * REVOCATION. This credential lives forever in a handset's message history. It must die when
--     the job is reassigned, and an admin must be able to kill it. A JWT is valid until it
--     expires, full stop.
--   * SCOPE. auth.AuthedUser carries an id and a role and nothing else, so a JWT minted for a
--     technician would authorise every job they will ever hold — a password sent by SMS, not a
--     scoped grant.
--   * A denormalised technician_id (below), which is what makes reassignment self-enforcing.
--
-- WHY SHA-256 AND NOT BCRYPT, deviating from otp_challenges. The OTP is six digits — low entropy,
-- guessable, so it is deliberately slow-hashed. This token is 32 crypto-random bytes. There is
-- nothing to slow down, and bcrypt would also force a table scan on every request instead of an
-- indexed equality.

-- +goose Up

CREATE TABLE job_links (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    booking_id UUID NOT NULL REFERENCES bookings (id) ON DELETE CASCADE,

    -- DENORMALISED ON PURPOSE. Resolve compares this against bookings.technician_id: if an admin
    -- has reassigned the job, they differ and the old technician's link stops working instantly,
    -- with no revoke write and no coupling between this table and the rescue flow.
    technician_id UUID NOT NULL REFERENCES technicians (user_id) ON DELETE RESTRICT,

    -- The SHA-256 of the token. Never the token itself: a leaked database dump must not be a list
    -- of live credentials, the same rule otp_challenges follows.
    token_hash BYTEA NOT NULL UNIQUE,

    -- A hygiene backstop, NOT the validity rule. Whether a link may still act is decided by the
    -- booking's own state and its current technician; this only stops rows living forever.
    expires_at TIMESTAMPTZ NOT NULL,

    revoked_at   TIMESTAMPTZ,
    last_used_at TIMESTAMPTZ,

    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- One live link per booking. Reassignment must REVOKE the previous row rather than rely on the
-- resolve-time technician mismatch alone — otherwise issuing the new technician's link collides
-- with this index.
CREATE UNIQUE INDEX job_links_one_live_per_booking_idx
    ON job_links (booking_id) WHERE revoked_at IS NULL;

-- +goose Down
DROP INDEX IF EXISTS job_links_one_live_per_booking_idx;
DROP TABLE IF EXISTS job_links;
