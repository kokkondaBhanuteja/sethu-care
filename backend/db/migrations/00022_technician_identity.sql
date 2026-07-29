-- Technician identity for the customer's trust card.
--
-- The customer app's live-booking screen shows who is coming to the customer's home. That card
-- is the product's single strongest differentiator against gig marketplaces — these are salaried
-- employees, not strangers who signed up this morning — and until now there was nothing to render
-- it from: `users` has name and phone, `technicians` has capacity and scheduling, and neither has
-- a face or an employee number.
--
-- WHY A REVIEW COUNT. `technicians.rating` defaults to 5.00 (00003_identity.sql), so a technician
-- who has never been rated is indistinguishable from one with a perfect record. Rendering that
-- default is a fabricated trust signal, and a fabricated 5.0 permanently devalues every real one.
-- `RecomputeTechnicianRating` only ever wrote the average, so there was no way to tell the two
-- apart. With a count, the card can honestly say "New" until a rating is earned.

-- +goose Up

-- Nullable: most technicians will have no photo on day one, and a missing photo must render as
-- initials rather than block the card. Stored as a URL, matching how work photos are held
-- (00007_verification.sql) — the bytes live with the media provider, never in Postgres.
ALTER TABLE users ADD COLUMN photo_url TEXT NOT NULL DEFAULT '';

-- The number on the technician's ID badge, shown to the customer so a complaint or a compliment
-- can name a person. Nullable because existing rows have none; UNIQUE so two technicians can
-- never be issued the same one.
ALTER TABLE technicians ADD COLUMN employee_id TEXT;

CREATE UNIQUE INDEX technicians_employee_id_key
    ON technicians (employee_id) WHERE employee_id IS NOT NULL;

-- Maintained alongside `rating` by RecomputeTechnicianRating. Zero means "no rating yet", which
-- is what lets the UI show "New" instead of the 5.00 default.
ALTER TABLE technicians ADD COLUMN rating_count INT NOT NULL DEFAULT 0 CHECK (rating_count >= 0);

-- +goose Down
DROP INDEX IF EXISTS technicians_employee_id_key;
ALTER TABLE technicians DROP COLUMN IF EXISTS rating_count;
ALTER TABLE technicians DROP COLUMN IF EXISTS employee_id;
ALTER TABLE users DROP COLUMN IF EXISTS photo_url;
