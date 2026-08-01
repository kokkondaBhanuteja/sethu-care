# internal/subscription — CLAUDE.md

## Purpose
The quiet subscription: a percentage discount on every booking, **granted by ops, never bought in the app**, surfaced nowhere except the customer's own Account screen. Full design and rationale: `docs/superpowers/specs/2026-08-01-quiet-subscription-design.md`. This slice built the domain, the price hook into `booking`, and the customer's own read (`GET /me/subscription`). The admin grant/revoke endpoints and all UI are a separate task, built on top of this package.

## Responsibilities
- `ResolveDiscountBps(ctx, customerID, now)` — answers `internal/booking`'s `DiscountResolver` question. Passed to `booking.WithDiscountResolver` as a bare method value (no adapter type): "no subscription", "REVOKED", and "lapsed past its IST-date expiry" all answer identically — `(0, nil)` — so a lapsed member is never a special case and the feature is genuinely inert for anyone it does not apply to.
- `MySubscription(ctx, customerID)` — the Account screen's read. Returns `(nil, nil)` for "no subscription", not an error and not something the handler turns into a 404: "I have no subscription" is a normal answer.

## Owns
`subscription_plans`, `customer_subscriptions` (migration `00030_subscriptions.sql`).

## Allowed Dependencies
`storage` (+`sqlcgen`), stdlib, `pgx`, `google/uuid`.

## Forbidden Dependencies
- `booking` must NEVER import this package back (depguard `cores-must-not-import-consumers` lists `subscription` explicitly). The seam runs the other way: `booking` declares `DiscountResolver`, a function type it owns; this package's `Service.ResolveDiscountBps` merely happens to have that exact signature. Wiring (`booking.WithDiscountResolver(subscriptions.ResolveDiscountBps)`) lives in `cmd/api/main.go`, not in either package.
- `httpapi`/`huma`/`config`.

## Contains
- `service.go` — `Service`, `NewService(pool)`, `ResolveDiscountBps`, `MySubscription`, `activeSubscription` (the one query, shared by both — reads the row the partial unique index guarantees is unique per customer, whatever its date). `Membership` (the Account-screen shape: plan name, discount, valid-until — deliberately NOT `granted_by`/`note`, which are ops bookkeeping) and `CustomerSubscription` (the full row, for this package's own use and for the admin task). `Status` (`StatusActive`/`StatusRevoked`) + `AllStatuses()` — the enum pinned against `customer_subscriptions.status`'s DB CHECK by `internal/schema`'s drift test.
- `expiry.go` — `CustomerSubscription.activeAt(now)`: the ONE definition of "is this subscription in force right now". Pure and clockless-by-parameter, exactly like `booking.customerCancelClosed`/`operatingHours.admits`. Expiry is by **IST calendar date** (`istZone`, a `time.FixedZone`, mirroring `internal/booking/hours.go`'s deliberate choice over `time.LoadLocation` — a scratch container without tzdata must not refuse every lookup), not by comparing raw instants against `ends_at`: a plan good "through 31 July" must still discount a 23:59 IST booking that day.

## Examples
```go
subscriptions := subscription.NewService(pool)
bookings := booking.NewService(pool, booking.WithDiscountResolver(subscriptions.ResolveDiscountBps))
// A customer with no subscription: bookings.Create prices at full list, byte-for-byte identical
// to what it would do with WithDiscountResolver never called at all.

membership, err := subscriptions.MySubscription(ctx, customerID)
// membership == nil, err == nil means "no subscription" — the handler must NOT turn that into 404.
```

## Best Practices
- **The price is fixed at booking time.** `ResolveDiscountBps` is asked exactly once, inside `booking.Create` — never poll it again for an existing booking. If a job outlives the subscription, the customer still pays what they were quoted.
- `discount_bps` on `customer_subscriptions` is a **snapshot** taken at grant time, not re-read from `subscription_plans` live. Editing a plan's rate must never silently re-cut an existing member's negotiated terms — the admin task's Grant must copy the plan's current `discount_bps` into the new row and never join back to the plan for pricing afterwards.
- One active subscription per customer is enforced by the partial unique index `customer_subscriptions_one_active_idx` (`WHERE status = 'ACTIVE'`) — not by an application-level check-then-insert, which races. The admin task's Grant must translate `storage.IsSQLState(err, storage.SQLStateUniqueViolation)` into a typed error, the same pattern `reviews.Submit` uses for `ErrAlreadyReviewed`.
- Never do discount arithmetic here on raw `int64` — call `money.Money.Discount(bps)` at the one place it runs, `internal/booking`'s `Create`.

## Common Mistakes
- Writing `REVOKED` for an expired-by-date subscription, or checking `ends_at` instead of `status` to decide "was this revoked". Expiry and revocation are two different, independently-tracked facts — `activeAt` checks both, and both matter, but neither implies the other in storage.
- Re-resolving the discount anywhere outside `booking.Create` (e.g. on a later transition) — the price must be fixed once, at booking time.
- Reaching for `ledger`'s `CREDIT_ISSUED`/`CREDIT_REDEEMED` instead of this package. A discount is quoted upfront, not refunded after the fact as goodwill — those are a different mechanism for a different problem.
- Comparing `ends_at` against `now` directly instead of through `activeAt`/`endOfISTDate` — a raw instant comparison lapses the subscription at an arbitrary time of day instead of at the end of its last valid IST date.
