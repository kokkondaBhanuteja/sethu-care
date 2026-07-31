# internal/booking — CLAUDE.md

## Purpose
The core bounded context: the lifecycle of a job. `booking` is the source of truth for what has happened to a booking and the publisher of the events every other context reacts to (assignment, payment, OTP, notification, review all *listen* to booking — they do not live inside it).

## Responsibilities
- Own the pure state machine: 13 states × 13 actions in `state.go` + `statemachine.go`, with no default/fallthrough — a `(state, action)` pair absent from the table is illegal.
- `Create` a booking (order + booking DRAFT + item + `booking.created`) in one transaction.
- `Apply` a transition atomically: re-read → authorize (role + ownership) → optional Guard → pure decision → optimistic CAS → append `booking_events` → `audit.Record` → conditional outbox.
- Read models: `Get` (with `AllowedActions`), `ListForCustomer`, `ListForTechnician` (active work ASSIGNED→AWAITING_COMPLETION, plus anything COMPLETED today IST — derived from `booking_events`, not a column on `bookings` — so a job doesn't vanish the instant it finishes; completed rows sort below active ones); admin console reads in `admin.go`: `AdminList` (segment/state/zone/service/search filters, keyset cursor newest-created first, per-segment counts) and `AdminDetailByID` (full record + `booking_events` timeline). Like `ListForTechnician` these join users/services/addresses (+ the completed job's review) for display only.

## Owns
`bookings`, `booking_items`, `booking_events` (append-only). Also writes `orders` and `outbox` rows during `Create`/`Apply` (P0 seam: one-order-one-booking; order creation moves out in P3).

## Allowed Dependencies
`identity` (for `Role` only), `money`, `flow`, `audit`, `storage` (+`sqlcgen`), stdlib, `pgx`, `google/uuid`. The pure half (`state.go`, `statemachine.go`) may import **only** `fmt`/`errors` — enforced by depguard.

## Forbidden Dependencies
- `httpapi`/`huma`/`config` (never — it's a core, not transport).
- Any consumer: `ledger`, `notifications`, `ops`, `verification`, `reviews`, `media` — depguard `cores-must-not-import-consumers`. They listen to booking's events; booking never imports them.
- No DB/pgx/context in `state.go`/`statemachine.go` — if the machine "needs" a database to decide legality, the design has leaked.

## Contains
- `state.go` — `State`, `Action` enums (+`AllStates`/`AllActions`/`Valid`/`IsTerminal`/`String`). **CANCELLED is NOT terminal** since the rescue console's 10-second cancel undo: its one exit is `ESCALATE → ESCALATED` (the compensation). COMPLETED and FAILED stay terminal — both have moved money.
- `statemachine.go` — the `transitions` table, pure `Apply(from, action)`, `AllowedActions`, `ParseState`; `IllegalTransitionError`, `UnknownStateError`. The undo windows themselves are TIME guards in `internal/rescue`, not machine rules.
- `permission.go` — `CanPerform(role, action)` (the role half of authz).
- `hours.go` — the operating-hours gate: `WithOperatingHours(open, close)` in minutes past midnight IST, `operatingHours.admits(now)` (pure), `OutsideOperatingHoursError` (→422, carrying the window so the app can say WHEN we open). Equal open/close means ALWAYS OPEN and is the default — an unconfigured deployment must not refuse every booking. A window that wraps midnight reads as spanning the night, not as empty. IST is a `time.FixedZone(+05:30)`, deliberately not `LoadLocation`: a scratch container without tzdata would otherwise refuse every booking because it cannot tell the time, and India has had no DST since 1945.
- **The three creation-time gates, in order** (`Create`): quantity → operating hours (no database needed, so it refuses before taking a connection) → serviceability → variant. Coverage is checked BEFORE the variant on purpose, so a customer outside our area hears the real reason instead of something about the service they picked.
- **The cancel window** (`service.go`): `WithCancelWindow`, `customerCancelClosed(now, deadline, technicianCommitted)` (pure, the ONE definition of the rule), `withoutCancel`, `CancelWindowClosedError` (→409). Stamped on `ActionConfirm` by the database clock inside the existing CAS — gated on the ACTION, not the destination state, because RESCHEDULED re-enters CONFIRMED via RESUME and must not mint a second window. `allowed_actions` is filtered for customers in `GetFor`/`DetailFor`, never in `AllowedActions` (pure and clockless by depguard rule, and it has no actor); skipping that filter would render a cancel button that always 409s. See D2a in `docs/Booking-Workflow-Decisions.md` for why the flat 60-second cutoff was amended.
- `service.go` — `Service`, `NewService(pool, ...Option)`, `WithFlow`/`WithCancelWindow`/`WithOperatingHours`, `Create`, `Get`, `GetFor`, `ListForCustomer`, `ListForTechnician`, `Apply`, `TransitionInput` (Actor/ActorRole/AssignTechnician/Guard/PaymentMethod/`Meta` — recorded verbatim on the `booking_events` row, `{}` when nil/`ExpectedVersion` — pins the CAS to the version the CALLER read; the admin console's stale-version guard). Errors: `ConflictError` (409), `ScheduleConflictError` (23P01→409), `ForbiddenError` (403), `ErrBookingNotFound`, `ErrVariant*`, `ErrInvalidQuantity`.
- `detail.go` — `Detail` + `DetailFor(ctx, bookingID, actorID, role)`: the live-booking read
  `GET /bookings/{id}` serves, restricted to a party (reuses `View.visibleTo` so the two reads can
  never disagree about who may see a booking). `Detail.CustomerName`/`CustomerPhone` are the
  customer's own contact details — served to every caller `DetailFor` returns a `Detail` to at all,
  since that set is already exactly {the customer, their assigned technician, an admin}; the
  assigned technician needs the phone to reach the customer at the door (`GetBookingDetail` in
  `db/queries/booking.sql`, same reason `ListForTechnician`/`JobForTechnician` already carry it).
  `CustomerPhone` is `""` once the customer has anonymised their account
  (`identity.DeleteAccount`/`ScrubUser`) — blanked at the query, not passed through as the scrubbed
  `deleted:<uuid>` bookkeeping token, which is not a number anyone could dial. `CustomerName` is
  left as the scrub's own "Deleted user" — honest, not blank.
- `admin.go` — the console read models: `AdminList`/`AdminDetailByID`, `AdminSegment` (active/completed/cancelled — cancelled also holds FAILED), `AdminListInput`, `AdminPage`, `AdminDetail`, `ErrInvalidCursor` (→ 400). A non-empty search spans every segment; the cursor is base64("createdAtNanos|id") with a limit+1 peek so a full last page mints no cursor.

## Examples
```go
svc := booking.NewService(pool, booking.WithFlow(controller))
newState, err := svc.Apply(ctx, bookingID, booking.ActionVerifyStart, booking.TransitionInput{
    Actor:     &technicianID,
    ActorRole: identity.RoleTechnician,
    Guard:     verificationSvc.Guard(bookingID, verification.PurposeStart, code), // runs inside the tx
})
```

## Best Practices
- Every write goes through `storage.InTx`; the state change, its `booking_events` row, audit, and outbox commit together or not at all.
- Add a transition ONLY in the `transitions` table of `statemachine.go`. Add an action → also update `Valid()`, `CanPerform`, `publishedEventFor` (all `exhaustive`-linted) in the same PR.
- Authorize before the legality check, so an unauthorized caller can't probe what's legal.
- CAS on `version`; 0 rows ⇒ `ConflictError`. Never `SELECT ... UPDATE` without the version guard.

## Common Mistakes
- Defining a transition anywhere but `statemachine.go` (depguard blocks it).
- Importing pgx/context into the pure half.
- Booking a new action's event/authz without updating the exhaustive switches (build fails — that's the safety net working).
- Pricing a booking from client input: the total is computed in `Money` from the variant, never taken from the request.
