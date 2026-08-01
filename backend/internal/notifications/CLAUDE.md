# internal/notifications — CLAUDE.md

## Purpose
The customer-facing voice of the system. Consumes booking events off the outbox and, for the ones a customer should hear about, records and sends a message. Also the seam that delivers job OTP codes (START/COMPLETION).

## Responsibilities
- `Notify` — record + deliver a booking event to the customer, idempotently, choosing PUSH or SMS (never both — see "Channel selection" below).
- `SendJobCode` — deliver a freshly issued job OTP to the booking's customer (never persisted).
- Keep an append-only durable record of what the customer was told (`notification_log`).

## Owns
`notification_log`.

## Allowed Dependencies
`sms` (the `Sender`/OTP port), `storage/sqlcgen`, `pgx`, `google/uuid`, stdlib.

## Forbidden Dependencies
- No `httpapi`, no other domain services. It is a leaf consumer invoked via the outbox; it does not call back into booking/ledger/etc. This is why `PushSender` is declared LOCALLY (below) instead of importing `internal/push` — `internal/app` supplies the concrete adapter.

## Contains
- `Channel` enum (`ChannelSMS`, `ChannelPush`). NOTE: this enum lacks `Valid()`/`Parse()` and is NOT in the drift test even though it backs `notification_log.channel` CHECK — a known gap (Phase 6) to close, not to copy.
- `Service` — `NewService(pool, sender, log, opts...)`, `WithOTPSender(sender)` (route job codes through a dedicated MSG91 template; else fall back to the generic Sender), `WithPushSender(sender)` (see below).
- `PushSender` / `PushNotification` — the local interface + minimal struct `Notify` uses for the push half of channel selection. `internal/app.NewCustomerPushSender(*push.Service)` is the production adapter (wired in `cmd/api/main.go`).
- `Notify(ctx, eventType, bookingID)` — looks up recipient, runs channel selection (below), `InsertNotification` (idempotent via `(booking_id, event_type)` unique index; `inserted == 0` → already sent), then delivers via the chosen channel. Events with no template (`messageFor` returns false) are skipped, returning nil so the outbox marks them handled.
- `SendJobCode(ctx, bookingID, purpose, code)` — sends via `otp` sender if set (template owns the copy), else generic Sender with `codeMessage`. Deliberately NOT written to `notification_log` (never persist a plaintext OTP). Always SMS — the customer reads this code aloud to the technician, so it must reach a phone that can display it even without the app.
- `SendJobLink(ctx, bookingID, technicianID, url)` — texts the technician their per-job link. **No
  longer called on the routine assignment path.** `internal/app`'s `booking.assigned` consumer now
  notifies by push (`push.Service.NotifyUser`) — see that package's CLAUDE.md. `SendJobLink` and the
  `joblink` package it depends on are retained as an ops BREAK-GLASS for a broken handset (the
  `/j/:token` route still resolves existing links) — nothing currently calls `SendJobLink`
  automatically; a manual ops trigger to re-mint and re-send a link is future work, not yet wired.
- `sender.go` — `Outbound` message, `Sender` port, `LogSender` (dev/test default: the log IS the delivery).
- `messageFor(eventType)` — the template table for customer-facing events.

## Channel selection (push vs. SMS, never both)
Push is a CONVENIENCE for a customer, unlike the technician app where it is the only channel. So:
- Only `pushWorthyEvents` (`BookingAssigned`, `TechnicianEnRoute`) are even considered for push —
  see `notifications.go`'s doc comment on that map for why those two and not the rest (in short:
  they are genuinely new information the customer is not already looking at; the others are either
  redundant with a moment the customer is already living through, or rare enough that SMS's
  durability matters more than a lock-screen banner).
- For a push-worthy event, `Notify` calls `PushSender.NotifyUserIfRegistered` FIRST (before
  recording anything). `delivered == true` → record and skip SMS: the customer already has it.
  `delivered == false` → record and send SMS: this covers BOTH "never registered a device" and
  "registered a device but every one of them failed" identically, on purpose, so a stale token can
  never leave a customer silent. A non-nil `err` (the push side could not even determine device
  state) is a HARD failure that returns before anything is recorded, so the outbox retries the
  whole event rather than silently downgrading to SMS.
- `WithPushSender` is nil in every environment that hasn't wired it (all existing tests, and any
  deployment that constructs `Service` without the option) — the pre-feature behavior (always SMS,
  for every event with a template) is exactly what you get.
- The event's own SMS copy (`messageFor`) is reused verbatim as the push body — `pushTitleFor`
  supplies only the bolded lock-screen title, since duplicating a second copy-of-record for the same
  event would be a second place for the two to drift out of sync.

## Examples
```go
svc := notifications.NewService(pool, notifications.NewLogSender(log), log,
    notifications.WithOTPSender(msg91),
    notifications.WithPushSender(app.NewCustomerPushSender(pushService)))
// Wired as an outbox consumer in internal/app:
dispatcher.SubscribeAll(func(ctx context.Context, e outbox.Event) error {
    if e.AggregateType != "booking" { return nil }
    return svc.Notify(ctx, e.EventType, e.AggregateID)
})
```

## Best Practices
- Keep idempotency at the DB unique index — a redelivered event must record and send nothing.
- Never log or persist an OTP code (`SendJobCode` bypasses the log on purpose).
- Return an error on a Send failure so the outbox retries (at-least-once, like every consumer).
- Treat "push not delivered" (no device, or every device failed) as one case, not two — both fall
  back to SMS. Do not try to special-case "at least one device existed" into anything other than a
  fallback; the customer cannot tell the difference and must not go silent either way.

## Common Mistakes
- Adding a new `Channel` value without the full enum pattern + DB CHECK + drift-test entry.
- Persisting job codes into `notification_log` (turns the audit log into a credential store).
- Interpolating unvalidated per-booking data into copy — templates are deliberately static for now.
- Sending BOTH push and SMS for the same event ("just to be safe") — it costs real SMS money on
  every booking and reads as spam to the customer.
- Adding an event to `pushWorthyEvents` without asking whether the customer is already looking at
  the live screen or about to get a different SMS (like `TechnicianArrived`'s OTP) at that exact
  moment — that is the over-notifying failure mode this design exists to avoid.
