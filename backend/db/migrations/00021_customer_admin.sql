-- Customer administration: the admin console's demand-side write.
--
-- One aggregate, owned by internal/customerops:
--
--  * customer_admin_states — one row per customer holding the ADMIN-imposed standing
--    (active / blocked). Kept out of `users` (identity's aggregate) for the same reason
--    provider_admin_states is kept out of `technicians`: a block is an admin decision ABOUT a
--    customer, not a fact of the customer's own account — and it carries its own
--    optimistic-concurrency version, which the console echoes on every customer mutation.
--    Absence of a row means ACTIVE at version 0. History lives in audit_logs (the block writes
--    an entry in the same transaction), so this table holds only the CURRENT standing.
--
-- Blocking stops NEW bookings only (admin spec §6.24). It deliberately does NOT touch
-- `users.is_active` — that flag gates LOGIN, and a blocked customer must still be able to sign in
-- to see the bookings they already have. The booking path is what consults this table.
--
-- Enum casing follows provider_admin_states: the standing is UPPER_SNAKE per repo convention, the
-- reason codes are stored EXACTLY as the frozen admin API contract spells them (lowercase) so no
-- mapping layer can drift from the wire. Both are pinned by internal/schema/drift_test.go against
-- the Go constants in customerops.

-- +goose Up

CREATE TABLE customer_admin_states (
    customer_id UUID PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,

    standing TEXT NOT NULL DEFAULT 'ACTIVE'
        CHECK (standing IN ('ACTIVE', 'BLOCKED')),

    -- Why the CURRENT standing was imposed. Nullable: an ACTIVE (unblocked) row keeps no reason.
    reason_code TEXT
        CHECK (reason_code IN ('abusive_behaviour', 'fraud_suspected', 'payment_default',
                               'repeated_cancellations', 'safety_incident', 'other')),
    note TEXT NOT NULL DEFAULT '',

    -- A block is standing until an admin lifts it; there is no scheduled expiry, so unlike a
    -- provider suspension this table needs no `until` column.
    CONSTRAINT customer_admin_states_block_states_its_reason
        CHECK (standing <> 'BLOCKED' OR reason_code IS NOT NULL),

    decided_by UUID REFERENCES users (id) ON DELETE RESTRICT,
    decided_at TIMESTAMPTZ,

    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    -- The optimistic-concurrency token the console echoes back (starts at 1 on first write; a
    -- customer with no row is version 0).
    version    BIGINT      NOT NULL DEFAULT 1
);

-- The booking path's exclusion read: "does a block stand against this customer right now?"
CREATE INDEX customer_admin_states_blocked_idx ON customer_admin_states (customer_id)
    WHERE standing <> 'ACTIVE';

-- +goose Down
DROP TABLE IF EXISTS customer_admin_states;
