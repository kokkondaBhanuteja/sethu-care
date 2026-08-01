# internal/subscription — CLAUDE.md

## Purpose
The quiet subscription: a percentage discount on every booking, **granted by ops, never bought in the app**, surfaced nowhere except the customer's own Account screen and the admin console's customer profile. Full design and rationale: `docs/superpowers/specs/2026-08-01-quiet-subscription-design.md`. One slice built the domain, the price hook into `booking`, and the customer's own read (`GET /me/subscription`). This slice added the admin write surface (Grant/Revoke), the plan catalogue read (`ListPlans`), and the admin console's own read (`AdminSubscriptionFor`) — the `/ops/customers/{id}/subscription/{grant,revoke}` handlers and the `SubscriptionCard` UI live in `internal/httpapi/admin_subscription.go` and `frontend/apps/admin/src/features/customers/`, built on top of this package exactly as this file once said they would be.

## Responsibilities
- `ResolveDiscountBps(ctx, customerID, now)` — answers `internal/booking`'s `DiscountResolver` question. Passed to `booking.WithDiscountResolver` as a bare method value (no adapter type): "no subscription", "REVOKED", and "lapsed past its IST-date expiry" all answer identically — `(0, nil)` — so a lapsed member is never a special case and the feature is genuinely inert for anyone it does not apply to.
- `MySubscription(ctx, customerID)` — the Account screen's read. Returns `(nil, nil)` for "no subscription", not an error and not something the handler turns into a 404: "I have no subscription" is a normal answer.
- `ListPlans(ctx)` — the catalogue ops grants from (`GET /ops/subscription-plans`). Excludes a retired (`is_active = FALSE`) plan going forward; every existing grant against one keeps resolving through its own snapshot regardless.
- `Grant(ctx, GrantInput)` — one operator decision to give a customer a plan. One `storage.InTx`: existence check, plan lookup (404 if missing or retired), snapshot `discount_bps`/`ends_at` from the plan AT THIS INSTANT, insert, `audit.Record("SUBSCRIPTION_GRANT")` — row and audit entry commit together or not at all. A second ACTIVE grant for the same customer translates the partial unique index's 23505 into `ErrAlreadyActive`, a clean 409 ("revoke it first"), never a 500.
- `Revoke(ctx, RevokeInput)` — one operator decision to end a plan early. Requires a substantive note (≥`revokeNoteMinLength` characters — revoking ends a negotiated deal, not a stray click), CAS's on `ExpectedVersion`, writes `REVOKED` and `audit.Record("SUBSCRIPTION_REVOKE")` in the same transaction. `StaleVersionError` (409) when the console's version is no longer current; `ErrNoActiveSubscription` (404) when there is nothing to revoke.
- `AdminSubscriptionFor(ctx, customerID)` — the admin console's own read: the FULL row (unlike `Membership`, which withholds `granted_by`/`note` from the customer). `nil, nil` for "never held one, or every grant was revoked" — same contract as `activeSubscription`, exported here for the admin surface.

## Owns
`subscription_plans`, `customer_subscriptions` (migration `00030_subscriptions.sql`). The three-tier seed catalogue (`Hostel Partner` 10%/90d, `PG Partner` 15%/180d, `Landlord Partner` 20%/365d) lives in `db/seed.sql`, fixed UUIDs + `ON CONFLICT (id) DO UPDATE` — see that file's own comment for the reasoning behind the three rates.

## Allowed Dependencies
`storage` (+`sqlcgen`), `audit`, stdlib, `pgx`, `google/uuid`.

## Forbidden Dependencies
- `booking` must NEVER import this package back (depguard `cores-must-not-import-consumers` lists `subscription` explicitly). The seam runs the other way: `booking` declares `DiscountResolver`, a function type it owns; this package's `Service.ResolveDiscountBps` merely happens to have that exact signature. Wiring (`booking.WithDiscountResolver(subscriptions.ResolveDiscountBps)`) lives in `cmd/api/main.go`, not in either package.
- `httpapi`/`huma`/`config`.

## Contains
- `service.go` — `Service`, `NewService(pool)`, `ResolveDiscountBps`, `MySubscription`, `activeSubscription` (the one query, shared by every read in this package — reads the row the partial unique index guarantees is unique per customer, whatever its date). `Membership` (the Account-screen shape: plan name, discount, valid-until — deliberately NOT `granted_by`/`note`, which are ops bookkeeping) and `CustomerSubscription` (the full row). `Status` (`StatusActive`/`StatusRevoked`) + `AllStatuses()` — the enum pinned against `customer_subscriptions.status`'s DB CHECK by `internal/schema`'s drift test.
- `expiry.go` — `CustomerSubscription.ActiveAt(now)`: the ONE definition of "is this subscription in force right now" — EXPORTED (not the package-private `activeAt` it started as) because the admin read (`AdminSubscriptionFor`'s consumer, `httpapi`'s `subscriptionDTO`) needs the SAME IST-date rule to decide whether a held-but-lapsed row is still discounting, without re-deriving the comparison at the transport layer. Pure and clockless-by-parameter, exactly like `booking.customerCancelClosed`/`operatingHours.admits`. Expiry is by **IST calendar date** (`istZone`, a `time.FixedZone`, mirroring `internal/booking/hours.go`'s deliberate choice over `time.LoadLocation` — a scratch container without tzdata must not refuse every lookup), not by comparing raw instants against `ends_at`: a plan good "through 31 July" must still discount a 23:59 IST booking that day.
- `grant.go` — the admin write surface, mirroring `providerops/standing.go`'s shape exactly: `Plan`/`ListPlans`, `GrantInput`/`Grant`, `RevokeInput`/`Revoke`, `AdminSubscriptionFor`, the error family (`ErrCustomerNotFound`, `ErrPlanNotFound`, `ErrAlreadyActive`, `ErrNoActiveSubscription`, `ErrRevokeNoteRequired`) and `StaleVersionError`.

## Examples
```go
subscriptions := subscription.NewService(pool)
bookings := booking.NewService(pool, booking.WithDiscountResolver(subscriptions.ResolveDiscountBps))
// A customer with no subscription: bookings.Create prices at full list, byte-for-byte identical
// to what it would do with WithDiscountResolver never called at all.

membership, err := subscriptions.MySubscription(ctx, customerID)
// membership == nil, err == nil means "no subscription" — the handler must NOT turn that into 404.

granted, err := subscriptions.Grant(ctx, subscription.GrantInput{
    CustomerID: customerID, PlanID: planID, ActorID: actor.ID, // actor from the TOKEN, never the body
})
// A second Grant while one is ACTIVE returns ErrAlreadyActive (409), not a 500.

err = subscriptions.Revoke(ctx, subscription.RevokeInput{
    CustomerID: customerID, ActorID: actor.ID, Note: "Deal concluded.", ExpectedVersion: granted.Version,
})
// The customer's NEXT booking now resolves ResolveDiscountBps to (0, nil) — full list price.
```

## Best Practices
- **The price is fixed at booking time.** `ResolveDiscountBps` is asked exactly once, inside `booking.Create` — never poll it again for an existing booking. If a job outlives the subscription, the customer still pays what they were quoted.
- `discount_bps` on `customer_subscriptions` is a **snapshot** taken at grant time, not re-read from `subscription_plans` live. `Grant` copies the plan's CURRENT `discount_bps`/`duration_days` into the new row at the instant of granting and never joins back to the plan for pricing afterwards — editing a plan's rate must never silently re-cut an existing member's negotiated terms.
- One active subscription per customer is enforced by the partial unique index `customer_subscriptions_one_active_idx` (`WHERE status = 'ACTIVE'`) — not by an application-level check-then-insert, which races. `Grant` translates `storage.IsSQLState(err, storage.SQLStateUniqueViolation)` into `ErrAlreadyActive`, the same pattern `reviews.Submit` uses for `ErrAlreadyReviewed`.
- `Revoke` requires a substantive note and CASes on `ExpectedVersion` — mirroring `providerops.Reject`'s note floor and `providerops`/`customerops`'s standing-change CAS respectively. Revoking is destructive to a commercial arrangement; it must be a deliberate, reasoned, non-racing action.
- Never do discount arithmetic here on raw `int64` — call `money.Money.Discount(bps)` at the one place it runs, `internal/booking`'s `Create`.

## Common Mistakes
- Writing `REVOKED` for an expired-by-date subscription, or checking `ends_at` instead of `status` to decide "was this revoked". Expiry and revocation are two different, independently-tracked facts — `ActiveAt` checks both, and both matter, but neither implies the other in storage.
- Re-resolving the discount anywhere outside `booking.Create` (e.g. on a later transition) — the price must be fixed once, at booking time.
- Reaching for `ledger`'s `CREDIT_ISSUED`/`CREDIT_REDEEMED` instead of this package. A discount is quoted upfront, not refunded after the fact as goodwill — those are a different mechanism for a different problem.
- Comparing `ends_at` against `now` directly instead of through `ActiveAt`/`endOfISTDate` — a raw instant comparison lapses the subscription at an arbitrary time of day instead of at the end of its last valid IST date.
- Treating "no active row" and "a lapsed-but-unrevoked row" as the same thing at the admin layer: the partial unique index keys on `status` alone, so a plan that lapsed by date six months ago still blocks a NEW `Grant` (→ `ErrAlreadyActive`) until an admin explicitly `Revoke`s the stale row. `AdminSubscriptionFor` + `ActiveAt` is how the admin UI tells the two apart (`hasSubscription` vs `isCurrentlyActive`).
- Taking the acting admin id from anywhere but the caller's own token (`httpapi`'s `userFromContext`) — never from the request body, which would make the audit trail forgeable.
