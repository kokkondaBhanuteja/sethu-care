-- Where SETHU-CARE will accept a booking, keyed by pincode.
--
-- WHY THIS EXISTS. Dispatch matches a technician to a job on `a.city = t.city`
-- (db/queries/ops.sql) and `addresses.city` is free TEXT with no constraint, so "bengaluru" and
-- "Bengaluru" are different cities to that join. A booking placed somewhere we do not actually
-- cover therefore finds zero candidates, sits in SEARCHING until SETHU_DISPATCH_TIMEOUT (ten
-- minutes), auto-FAILs, and issues an automatic goodwill credit — with no human anywhere in the
-- loop. Automated dispatch is what makes that silent; before slice 1 an operator would have seen
-- the booking sitting unassigned. This table is the gate that stops the funnel earlier, while the
-- customer is still on the address screen and can be told plainly.
--
-- WHY PINCODE AND NOT CITY. `pincode` already carries a format CHECK (^[1-9][0-9]{5}$) and is
-- unambiguous; city is exactly the free-text field whose ambiguity caused the problem. Keeping the
-- canonical city alongside it also gives a later change one place to normalise addresses from.
--
-- WHY AN EMPTY TABLE MEANS "SERVE EVERYWHERE". An unseeded table must not mean "refuse every
-- booking": that turns one forgotten deploy step into a total funnel outage, which is far worse
-- than the failure this gate exists to prevent. Empty therefore reads as UNCONFIGURED and behaves
-- exactly as the system did before this migration — no regression on the day it lands — and the
-- gate begins protecting bookings the moment the first row is inserted. `is_active` is what takes
-- an area out of service, so pausing a pincode never means deleting the row and never risks
-- emptying the table.
--
-- KNOWN LIMIT: this gates where a customer may book. It does NOT fix the underlying free-text
-- city join, so a serviceable pincode whose address city is spelled differently from the
-- technician's can still find no candidates. Normalising addresses.city through this table is the
-- follow-up.

-- +goose Up
CREATE TABLE service_areas (
    pincode    TEXT PRIMARY KEY CHECK (pincode ~ '^[1-9][0-9]{5}$'),
    city       TEXT        NOT NULL,
    is_active  BOOLEAN     NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON TABLE service_areas IS
  'Pincodes SETHU-CARE accepts bookings in. An EMPTY table means unconfigured and serves everywhere; is_active=false takes one area out of service.';

-- +goose Down
DROP TABLE service_areas;
