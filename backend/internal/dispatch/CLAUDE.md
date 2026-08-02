# internal/dispatch — CLAUDE.md

## Purpose
The automated dispatch engine: it turns `SEARCHING` into `ASSIGNED` without an operator. Before
this package, `SEARCHING` was terminal in practice — `ops.StartSearch` moved a confirmed booking
into it and nothing moved it out, so a customer watched "Finding your technician…" until a human
opened the assignment queue.

## Responsibilities
- `Tick(ctx)` — one pass: find bookings waiting in `SEARCHING`, rank eligible technicians, assign
  the best one, and fail bookings that have waited past the timeout.
- `Run(ctx)` — the ticker loop around `Tick`.

## Owns
None. Like `internal/rescue`, it owns no aggregate: every write goes through `booking.Apply`, so
the state machine, authorization, the version CAS and the outbox all behave exactly as they do for
a human operator. Its reads live in `db/queries/dispatch.sql`.

## Allowed Dependencies
`booking` (the command surface), `identity` (for `Role`), `storage/sqlcgen`, stdlib, `pgx`,
`google/uuid`.

## Forbidden Dependencies
`httpapi`/`huma`/`config` — the same rule `ops` follows. Tunables arrive as an `Options` value
from the composition root. Also `ledger` and `notifications`: the goodwill credit and the apology
SMS are already wired to `booking.failed`, and reaching for them here would duplicate that.

## Why a ticker and not an outbox consumer
Entering `SEARCHING` publishes **nothing** — `booking.publishedEventFor` returns no topic for
`ActionSearch` (and none for `ActionResume`), so there is no event to subscribe to. Dispatch is
also inherently time-based: a booking that finds nobody now must be retried shortly and abandoned
after a timeout, and neither of those is an event either. The precedent for a periodic worker is
the parked-gateway reconciler in `cmd/api/main.go`.

## THE CONCURRENCY LIMIT — run exactly one worker
Two workers cannot double-assign the same **booking**: the version CAS makes one of them lose, and
the loser's `ConflictError` is swallowed as benign.

They *can* assign the same **technician** to two different bookings in the same instant. The
constraint that would catch it, `bookings_no_double_book`, is `WHERE scheduled_for IS NOT NULL`,
and immediate bookings never set `scheduled_for` — so it is inert for exactly the bookings this
worker handles. `booking.Apply`'s per-technician lock needs Redis, which `docker-compose.yml` does
not start.

So a multi-replica deployment must set `SETHU_DISPATCH_ENABLED=false` on every instance but one.
The proper fix is a capacity constraint in the schema; until then this is a stated limit, not an
oversight.

## What the ranking actually does today
`ListDispatchCandidates` orders by distance, then acceptance rate, then rating, then `user_id`.
In slice 1 the first three are all inert:

- `technicians.last_lat`/`last_lng` are written only by `POST /me/location`, which needs a
  technician session — and slice 1 issues none, so every distance is the `1e12` sentinel.
- `acceptance_rate` is a constant `1.0000`; nothing writes it without an offer engine, which D3
  removed.
- `rating` defaults to `5.00` for everyone.

**So the `user_id` tiebreaker is not cosmetic — it is the whole ordering.** Without a total order,
Postgres may return a different row first on each execution, and two workers racing one booking
would pick different technicians. With it they pick the same one, exactly one wins the CAS, and
the other stops.

## MANUAL-assignment bookings are filtered out, not merely under-ranked

`ListSearchingBookingsForDispatch` (`db/queries/dispatch.sql`) joins `booking_items`/`services`
and requires `s.assignment_mode = 'AUTO'`. **This was a real, pre-existing gap this package shipped
with**, found and fixed during the appliance store's slice C3
(`docs/superpowers/specs/2026-08-01-appliance-store-design.md`): before the join existed, nothing
at the dispatch boundary ever read `assignment_mode` at all, so a `MANUAL` booking — the
Installation category's TV/AC install services, seeded since before this package existed — was
auto-assigned by this worker exactly like an `AUTO` one, in direct contradiction of ROADMAP §4.5
("an admin assigns deliberately — stock, a vehicle, a staircase") and ROADMAP.md:147 ("product
delivery + installation is MANUAL assignment... not auto-dispatched"). `TestTickDoesNotAssignA
ManualAssignmentBooking` (`dispatch_test.go`) pins this: it fails against the query with the join
removed. A `MANUAL` booking still enters `SEARCHING` via the normal `CONFIRM` → `ops.StartSearch` →
`ActionSearch` path (nothing about THAT changed) — it just sits there, visible to the admin
console's assignment queue, until a human calls `ops.Assign` (`{StateSearching, ActionAssign}` is
legal from either direction; only WHO drives it differs).

**Side effect, judged and recorded (C3 review minor): a `MANUAL` booking no longer times out via
`Tick`'s `failOne` either**, because `ListSearchingBookingsForDispatch` no longer returns it to
the worker AT ALL — the same query change that stopped the wrong auto-ASSIGN also stops the
auto-FAIL-with-goodwill-credit that used to (incorrectly) apply to it. Judged ACCEPTABLE, not a
regression to fix: that auto-fail was never a CORRECT behaviour for `MANUAL` work in the first
place — it is an automated decision (give up, refund) applied to logistics-heavy work the design
explicitly keeps human-driven (ROADMAP §4.5). `ops.sql`'s `ListAssignmentQueue` still surfaces
every `SEARCHING`/`ESCALATED` booking regardless of `assignment_mode`, ordered oldest-first, so a
forgotten `MANUAL` booking does not vanish — it rises to the top of the human queue the longer it
waits. Building a NEW automated timeout specifically for `MANUAL` bookings would reintroduce the
exact automation this design keeps out of this domain, trading one wrong kind of automatic
decision for another.

## Eligibility is the strict list, deliberately
`ListDispatchCandidates` reuses `ListCandidateTechnicians`' eligibility (same city, online, not on
leave, inside shift, under the concurrent-job cap, not admin-restricted, holds every required
skill) — **not** `AdminAssignCandidates`. That query keeps busy, off-shift and restricted
technicians on the list on purpose, because a human is reading it and may still want them. Auto-
assigning from it would hand work to a suspended technician with nobody in the loop to notice.

## Best Practices
- Benign failures (`IllegalTransitionError`, `ConflictError`, `ErrBookingNotFound`) mean "not ours
  any more" and must be swallowed, exactly as `ops.StartSearch` does, or the loop thrashes.
- One technician is claimed at most once per tick, or every booking in the batch is offered the
  same nearest person and all but one fails on the next pass.
- `Tick` is exported so tests drive it without waiting on a clock.

## Common Mistakes
- Reading `AdminAssignCandidates` because it already has the distance join (see above).
- Adding `FOR UPDATE SKIP LOCKED` to the scan by analogy with the outbox: `booking.Apply` opens
  its own transaction to `UPDATE` the same row, so a held row lock deadlocks against it.
- Back-dating a `booking_events` row in a test to simulate a long wait — the table is APPEND-ONLY
  and a trigger rejects `UPDATE`. Shrink the timeout instead.
- Running more than one worker.
