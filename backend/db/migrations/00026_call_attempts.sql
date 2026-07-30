-- The operator's record of trying to reach a customer.
--
-- WHY THIS EXISTS. rescue.ManualComplete refuses without at least one call-attempt id
-- (internal/rescue/actions.go), and CallContext always returned an EMPTY list because no call log
-- existed. So the admin console had nothing to offer an operator to select, and the completion escape
-- hatch was effectively closed.
--
-- THE SHARPER PROBLEM, and the reason a table alone would not have been enough: the ids arrive in the
-- REQUEST and were never checked against anything. Any string satisfied the gate. "Evidence" that the
-- caller invents is not evidence — it is a field to fill in. This table is what the ids are now
-- validated against, so a manual completion has to point at calls somebody actually logged, on THIS
-- booking.
--
-- outcome is TEXT + CHECK rather than an enum type: the drift test compares Go constants against the
-- CHECK, which is the pattern every other vocabulary in this schema uses.

-- +goose Up
CREATE TABLE call_attempts (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    booking_id    UUID        NOT NULL REFERENCES bookings (id) ON DELETE CASCADE,
    -- The operator who made the call. Not null: an attempt nobody is accountable for is not evidence.
    actor_user_id UUID        NOT NULL REFERENCES users (id),
    outcome       TEXT        NOT NULL
                    CHECK (outcome IN ('NO_ANSWER', 'BUSY', 'WRONG_NUMBER', 'REACHED', 'VOICEMAIL')),
    -- How long the call ran. The admin contract already declares durationSeconds, and it is real
    -- evidence: a 45-second ring that went unanswered is a different fact from a 2-second one.
    duration_seconds INTEGER  NOT NULL DEFAULT 0 CHECK (duration_seconds >= 0),
    -- Free-text context: what was said, or why the number failed.
    note          TEXT        NOT NULL DEFAULT '',
    called_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- The only read pattern: every attempt on one booking, newest first.
CREATE INDEX call_attempts_booking_idx ON call_attempts (booking_id, called_at DESC);

COMMENT ON TABLE call_attempts IS
  'Operator attempts to reach a customer. Manual completion validates its submitted ids against these rows — evidence the caller invents is not evidence.';

-- +goose Down
DROP TABLE call_attempts;
