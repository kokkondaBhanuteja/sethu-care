# internal/app — CLAUDE.md

## Purpose
The ASSEMBLY layer. Holds the composition wiring that would otherwise bloat `cmd/api/main.go` — specifically, wiring every domain service onto the outbox dispatcher as an event consumer. It is the one place allowed broad cross-domain imports.

## Responsibilities
- `RegisterConsumers` — the single list of event reactions (auto-search, the alert engine, dual-OTP issuance, billing, credits, notifications, ratings).

## Owns
none.

## Allowed Dependencies
Many domain services: `identity`, `ledger`, `notifications`, `ops`, `push`, `verification`, plus `outbox`, `money`. It is explicitly EXEMPT from depguard `cores-must-not-import-consumers` (it is the assembly layer, not a core). It does NOT import `joblink` any more — see below. Slice C3 adds `catalog`, `order`, `address`, `booking` — all cores, freely importable from here.

## Forbidden Dependencies
- Must NOT import `httpapi` (transport wires itself; assembly wires consumers).

## Contains
- `ConsumerDeps{Notifications, Ops, Verification, Ledger, Identity, Alert, FailedCredit, DevEchoOTP, Logger, Push, Catalog, Order, Address, Booking}`. `Push` is optional — nil sends no notification, which is what the test harnesses and the spec generator want. `Catalog`/`Order`/`Address`/`Booking` (slice C3) back the two fulfilment consumers below — required together once either `order.paid` or `appliance.sold` actually fires; a test harness that never emits those events (every pre-C3 consumers_test.go case) can leave them nil.
- **`JobLinks`/`JobLinkBaseURL` were REMOVED, not retained.** They used to carry `internal/joblink`'s
  service into this struct as a documented "ops break-glass" — but `joblink.Service.IssueIfAbsent`'s
  ONE caller was the assignment consumer `Push` replaced, and nothing else ever called it through
  this wiring: the fields were assigned in `cmd/api/main.go` and never read by `RegisterConsumers`.
  Ops ruling: do NOT build a new link-issuing endpoint to fill that gap — the honest fallback for a
  technician with a dead handset is ops REASSIGNING the job (dispatch already supports this), not
  minting a credential to work from a colleague's phone. `internal/joblink`, the `/jobs/link`
  endpoint, its auth middleware path, and the `/j/:token` route are all still fully wired (via
  `cmd/api/main.go`'s own `jobLinkService` variable and `httpapi.WithJobLinks`, entirely outside
  `ConsumerDeps` now) — links already sent before this change keep resolving. See
  `docs/superpowers/specs/2026-07-31-provider-app-slice-2-design.md` §1 and
  `apps/provider/src/features/job/CLAUDE.md`.
- `RegisterConsumers(dispatcher, deps)` — subscribes:
  - `SubscribeAll` → `outbox.LoggingHandler` (trace every event).
  - `SubscribeAll` → `Notifications.Notify` for `booking` aggregates (customer voice).
  - `booking.confirmed` → `Ops.StartSearch` (auto-search into the assignment queue).
  - `booking.escalated` → `Alert.RecordBookingEscalation` (the alert engine: one CRITICAL alert per escalation; idempotent on the outbox event id).
  - `booking.assigned` → `Push.NotifyUser` — the technician's assignment notification, and the ONLY
    routine channel by which they learn a job exists. It replaced an SMS + job link, which put the
    per-job message on the DLT critical path and handed the technician a second credential. A
    technician with no registered device receives nothing, silently: the app's hard
    notification-permission gate is what prevents that, and it cannot be repaired here. The
    technician is resolved via `Ops.TechnicianForBooking` (a thin read over `booking.Service.Get`,
    added to `ops` rather than `app` reaching into booking's tables directly); `ops.ErrNoTechnician`
    (the booking moved on before we got here — reassigned, cancelled, escalated) is swallowed as a
    no-op, same shape as `StartSearch`'s benign-failure handling.
  - `technician.arrived` → issue START OTP; `booking.awaiting_completion` → issue COMPLETION OTP (via `issueOTP`).
  - `booking.completed` → `Ledger.RecordCompletion` (decodes `payment_method` from the payload).
  - `booking.failed` → `Ledger.IssueFailureCredit` (goodwill credit).
  - `review.submitted` → `Identity.RecomputeTechnicianRating` (decodes `technician_id`).
  - **`order.paid` → `handleOrderPaid`** (slice C3): reads the paid order (`Order.Get`), no-ops if
    it is not a PRODUCT order (defence in depth — `internal/ledger` only ever emits this for a
    product order's capture), else calls `Catalog.ClaimUnits`. `catalog.ErrOutOfStock` →
    `Ledger.RecordOutOfStockRefund`. Idempotent via `ClaimUnits`' own `AlreadyClaimed`/
    `RecordOutOfStockRefund`'s own `CreditExistsForOrder` guards — this handler adds no guard of
    its own.
  - **`appliance.sold` → `handleApplianceSold`** (slice C3): idempotent via
    `Booking.ExistsForProductUnit` (redelivery creates nothing twice), resolves the customer's
    DEFAULT saved address (`Address.List`, default-first — checkout never captured a delivery
    address on the order, a gap this fallback covers, NOT papers over: no saved address at all
    means no booking can be created, logged at ERROR, not retried, ops must create it by hand) and
    the installation variant by slug (`Catalog.GetActiveVariantForServiceSlug`,
    `applianceInstallationServiceSlug = "appliance-installation"`), then `Booking.Create` +
    `Booking.Apply(ActionConfirm)` (system-acting-as-admin, the same nil-Actor/RoleAdmin shape
    `Ops.StartSearch` already uses) to land it in the assignment queue. The four "ops must act"
    causes — no delivery address, no installation variant, `Create` refused, `Confirm` refused —
    all go through `failFulfilment`, which logs at ERROR with a stable machine-filterable `reason`
    AND records a CRITICAL, acknowledgement-requiring alert against the ORDER
    (`Alert.RecordFulfilmentFailure`), so a paid order with nothing scheduled to deliver it reaches
    an operator in the admin console instead of only a log line. Recording the alert is
    best-effort (its own failure is logged, never retried). All four are then swallowed
    (`return nil`) rather than retried forever — retrying cannot fix an unserviceable address or a
    missing variant, and `internal/outbox`'s at-least-once retry has no backoff ceiling.
- `issueOTP(deps, purpose)` — idempotent handler: `Verification.IssueOTP` (no-op if a live code exists), dev-echoes the code when `DevEchoOTP`, then `Notifications.SendJobCode`.

## Examples
```go
dispatcher := outbox.NewDispatcher()
app.RegisterConsumers(dispatcher, app.ConsumerDeps{
    Notifications: notifSvc, Ops: opsSvc, Verification: verSvc,
    Ledger: ledgerSvc, Identity: identitySvc,
    FailedCredit: cfg.FailedCredit(), DevEchoOTP: cfg.DevEchoOTP, Logger: log,
})
worker := outbox.NewWorker(pool, dispatcher)
```

## Best Practices
- Add a new event reaction HERE, once — keep `cmd/api` a thin composition root.
- Every handler registered here must be idempotent (at-least-once outbox delivery).
- Match the event-type string EXACTLY to what the publisher writes (a typo silently drops the reaction — the review's motivation for a typed `topics` registry).

## Common Mistakes
- Importing `httpapi` (forbidden) or leaking transport concerns into assembly.
- Writing a consumer that isn't idempotent, causing double effects on redelivery.
- Putting business logic in the handler closure instead of delegating to the owning service.
