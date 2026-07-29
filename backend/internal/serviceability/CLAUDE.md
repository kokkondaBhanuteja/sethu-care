# internal/serviceability — CLAUDE.md

## Purpose
Answers where SETHU-CARE will accept a booking, keyed by pincode. It exists so the customer app
can ask BEFORE placing a booking; the authoritative gate is in `booking.Create`.

## Responsibilities
- `ForPincode(pincode)` — is this area covered, and what do we call it.

## Owns
`service_areas`. Queries in `db/queries/serviceareas.sql`.

## Allowed Dependencies
`storage/sqlcgen`, `pgx`, stdlib (`regexp`).

## Forbidden Dependencies
`httpapi`, `booking`, `config`. It answers a question; it never places or refuses a booking
itself — `booking.Create` does that, reading the same table inside its own transaction.

## Why the gate matters more than it looks
Dispatch matches technicians on `a.city = t.city` and `addresses.city` is free TEXT, so a booking
we cannot actually cover finds zero candidates, sits in SEARCHING for the full
`SETHU_DISPATCH_TIMEOUT` (ten minutes), auto-FAILs and auto-issues a goodwill credit — with nobody
in the loop. Automated dispatch is what made that silent; before slice 1 an operator would have
seen the booking sitting unassigned. This gate stops the funnel while the customer is still on the
address screen and can be told plainly.

## An empty table serves EVERYWHERE — this is deliberate
An unseeded roster must not mean "refuse every booking": that turns one forgotten deploy step into
a total funnel outage, far worse than the failure the gate prevents. Empty reads as UNCONFIGURED
and behaves exactly as the product did before the table existed, so this is safe to ship before
the roster is filled in. `is_active = false` is how an area is paused, so taking one out of
service never means deleting a row and never risks emptying the table.

Consequence for tests: fixtures that create bookings need no `service_areas` row, because an empty
table is permissive. Seed one only when testing the refusal.

## Two reads, one rule
`LookupServiceArea` (by pincode) serves the public endpoint; `IsAddressServiceable` (by address id)
serves `booking.Create`, keyed that way so the gate runs inside the transaction Create already
holds without a second read of the address. Both spell the same rule — change one, change the
other.

## Known limit
This gates WHERE a customer may book. It does not fix the free-text city join underneath, so a
serviceable pincode whose address city is spelled differently from the technician's can still find
no candidates. Normalising `addresses.city` through this table is the follow-up.

## Common Mistakes
- Reading `City` as a serviceability signal — it is `""` whenever the pincode is unlisted, which
  includes the unconfigured case where everything IS serviceable. Branch on `Serviceable` only.
- Reporting a missing address as "we do not serve your area": `IsAddressServiceable` returns no
  row for an unknown id, and `booking.Create` maps that to `ErrAddressNotFound` on purpose.
- Deleting a row to pause an area (flip `is_active` instead).
