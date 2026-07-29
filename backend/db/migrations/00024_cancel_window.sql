-- The customer's cancellation deadline, stamped when they CONFIRM.
--
-- WHY A COLUMN AND NOT A DERIVATION. Booking-Workflow-Decisions §8 item 2 proposed time-boxing
-- CANCEL against the CONFIRM timestamp read back out of `booking_events`, which needs no schema
-- change. The guard, though, runs inside the transition's own transaction — which has already
-- loaded the booking row — so a derivation adds a second query against the append-only event log
-- to every transition, not just to CANCEL. As a column the deadline arrives with the row that is
-- being locked and compare-and-swapped anyway, and the live-booking read gets it for free.
--
-- WHY NULLABLE, AND WHY NULL MEANS UNRESTRICTED. Every booking in flight at deploy time predates
-- this column. If NULL read as "window closed" the deploy would silently strip a working cancel
-- button from customers mid-booking; if it read as a deadline of `created_at + 60s` it would be
-- closed for all of them anyway. Backfilling is no better — their real windows are long past. So
-- NULL is UNRESTRICTED, and only a booking this code has actually stamped can have the affordance
-- taken away.
--
-- WHY THE DATABASE CLOCK. The deadline is written as `now() + interval` inside the transition's
-- own UPDATE (see ApplyBookingTransition), never computed in Go and passed down: one clock writes
-- every deadline regardless of which API instance served the CONFIRM.

-- +goose Up
ALTER TABLE bookings ADD COLUMN cancellable_until TIMESTAMPTZ;

COMMENT ON COLUMN bookings.cancellable_until IS
  'Deadline for customer self-cancellation, stamped on CONFIRM from the database clock. NULL means unrestricted. Admin cancellation ignores it entirely.';

-- +goose Down
ALTER TABLE bookings DROP COLUMN cancellable_until;
