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
- Any consumer: `ledger`, `notifications`, `ops`, `verification`, `reviews`, `media`, `subscription` — depguard `cores-must-not-import-consumers`. They listen to booking's events (or, for `subscription`, are called through a function type `booking` itself declares — see `WithDiscountResolver` below); booking never imports them.
- No DB/pgx/context in `state.go`/`statemachine.go` — if the machine "needs" a database to decide legality, the design has leaked.

## Contains
- `state.go` — `State`, `Action` enums (+`AllStates`/`AllActions`/`Valid`/`IsTerminal`/`String`). **CANCELLED is NOT terminal** since the rescue console's 10-second cancel undo: its one exit is `ESCALATE → ESCALATED` (the compensation). COMPLETED and FAILED stay terminal — both have moved money.
- `statemachine.go` — the `transitions` table, pure `Apply(from, action)`, `AllowedActions`, `ParseState`; `IllegalTransitionError`, `UnknownStateError`. The undo windows themselves are TIME guards in `internal/rescue`, not machine rules.
- `permission.go` — `CanPerform(role, action)` (the role half of authz).
- `hours.go` — the operating-hours gate: `WithOperatingHours(open, close)` in minutes past midnight IST, `operatingHours.admits(now)` (pure), `OutsideOperatingHoursError` (→422, carrying the window so the app can say WHEN we open). Equal open/close means ALWAYS OPEN and is the default — an unconfigured deployment must not refuse every booking. A window that wraps midnight reads as spanning the night, not as empty. IST is a `time.FixedZone(+05:30)`, deliberately not `LoadLocation`: a scratch container without tzdata would otherwise refuse every booking because it cannot tell the time, and India has had no DST since 1945.
- **The three creation-time gates, in order** (`Create`): quantity → operating hours (no database needed, so it refuses before taking a connection) → serviceability → variant. Coverage is checked BEFORE the variant on purpose, so a customer outside our area hears the real reason instead of something about the service they picked.
- **The cancel window** (`service.go`): `WithCancelWindow`, `customerCancelClosed(now, deadline, technicianCommitted)` (pure, the ONE definition of the rule), `withoutCancel`, `CancelWindowClosedError` (→409). Stamped on `ActionConfirm` by the database clock inside the existing CAS — gated on the ACTION, not the destination state, because RESCHEDULED re-enters CONFIRMED via RESUME and must not mint a second window. `allowed_actions` is filtered for customers in `GetFor`/`DetailFor`, never in `AllowedActions` (pure and clockless by depguard rule, and it has no actor); skipping that filter would render a cancel button that always 409s. See D2a in `docs/Booking-Workflow-Decisions.md` for why the flat 60-second cutoff was amended.
- `service.go` — `Service`, `NewService(pool, ...Option)`, `WithFlow`/`WithCancelWindow`/`WithOperatingHours`/`WithDiscountResolver`, `Create`, `Get`, `GetFor`, `ListForCustomer`, `ListForTechnician`, `Apply`, `TransitionInput` (Actor/ActorRole/AssignTechnician/Guard/PaymentMethod/`Meta` — recorded verbatim on the `booking_events` row, `{}` when nil/`ExpectedVersion` — pins the CAS to the version the CALLER read; the admin console's stale-version guard). Errors: `ConflictError` (409), `ScheduleConflictError` (23P01→409), `ForbiddenError` (403), `ErrBookingNotFound`, `ErrVariant*`, `ErrInvalidQuantity`. `ExistsForProductUnit(ctx, productUnitID)` (slice C3) is the appliance.sold consumer's idempotency guard — see `CreateInput.ProductUnitID` below.

- **`CreateInput.ProductUnitID` (slice C3 — the appliance store's delivery-and-install booking,
  docs/superpowers/specs/2026-08-01-appliance-store-design.md).** `nil` for every booking a
  customer places themselves — behaviour is byte-for-byte unchanged, the same "nil is the
  pre-feature default" contract `WithDiscountResolver` established. When set — only by
  `internal/app`'s `appliance.sold` consumer, never a customer request — `Create` forces BOTH
  `listTotal` and `lineTotal` to zero (skipping the discount-resolver branch entirely, since there
  is nothing to discount) and stamps `bookings.product_unit_id` from it, because the
  delivery+install is already paid for as part of the appliance's price: the same "quoted total
  zero, no payment step" shape a warranty repair already has (ROADMAP §6). This is what closes the
  warranty chain: `bookings.product_unit_id` set means a LATER repair booking against the same
  serial can be recognised as under warranty (`product_units.warranty_expires_at`, stamped once at
  claim time by `internal/catalog.ClaimUnits` and never recomputed). `db/queries/booking.sql`'s
  `CreateBooking` grew the matching nullable `product_unit_id` param;
  `BookingExistsForProductUnit` backs `ExistsForProductUnit` above.
- **`WithDiscountResolver` (`service.go`) — the quiet-subscription price hook.** `DiscountResolver` is a function type `booking` OWNS (`func(ctx, customerID, now) (discountBps int32, err error)`), not an interface bound to `subscription`'s concrete type — that is the whole seam that keeps depguard's `cores-must-not-import-consumers` satisfied while `internal/subscription.Service.ResolveDiscountBps` (exactly that signature) is passed in as a method value with zero adapter code. `nil` (the default) means full price, identically to a resolver that returns `(0, nil)` — every pre-existing `NewService(pool, ...)` call site, including every test harness and the OpenAPI spec generator, must keep compiling and pricing at list. `Create` asks the resolver EXACTLY ONCE and never again: the subscription is resolved at booking time and the price is then fixed, so a subscription lapsing while the job is still open does not change what the customer already agreed to pay. `Create` computes `listTotal` (the existing `variant.BasePricePaise.Mul(quantity)`, unchanged) and, only if a discount applied, a `lineTotal := listTotal.Discount(discountBps)` (`internal/money`'s one sanctioned discount formula). `bookings.list_total_paise` always carries `listTotal`; `bookings.quoted_total_paise`, `booking_items.line_total_paise` and `orders.total_paise` all carry `lineTotal` (the DISCOUNTED amount, what payment collection must match) — the three stay equal to each other by construction, and equal to `list_total_paise` too for a customer with no subscription. `Created`/`View`/`Detail` all carry both `QuotedTotal` and `ListTotal` so a client can decide for itself whether there is a struck-through list price to show.
- `detail.go` — `Detail` (carries `ListTotal` alongside `QuotedTotal` — see `WithDiscountResolver` above) + `DetailFor(ctx, bookingID, actorID, role)`: the live-booking read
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
