-- Who recorded a ledger row — not who HELD the money (technician_id already answers that for
-- cash), but who performed the action that wrote the row: an admin accepting cash at the
-- counter, or a technician depositing their own custody.
--
-- Nullable, and NO CHECK — this is a foreign key, not an enum. Every existing row (and every
-- future REVENUE/CASH_CUSTODY/CREDIT_ISSUED/CREDIT_REDEEMED row, which is booked by a
-- system/webhook consumer, not a named human) stays NULL DELIBERATELY: we do not know who
-- performed those and must not invent it. A read MUST treat NULL as "not recorded" — never as
-- "system" or "admin". Only CASH_DEPOSIT rows populate this column going forward.

-- +goose Up
ALTER TABLE ledger_entries
    ADD COLUMN actor_user_id UUID REFERENCES users (id) ON DELETE RESTRICT;

-- +goose Down
ALTER TABLE ledger_entries DROP COLUMN actor_user_id;
