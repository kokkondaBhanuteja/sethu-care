# internal/customerops — CLAUDE.md

## Purpose
The admin console's DEMAND side: the customer lookup and profile read models, and the block write.
The demand-side twin of `providerops` — same shape, much smaller surface, because an admin does far
less to a customer than to a provider.

## Responsibilities
- `List(ListInput)` — the §6.23 lookup. Search matches name or phone (case-insensitive); an empty
  query lists everyone by name so the screen is never blank. Keyset cursor on `(name, id)` with the
  limit+1 peek, because an operator working a list while new customers sign up must not see a row
  twice or skip one — which is exactly what OFFSET does under concurrent inserts. **Rows carry a
  MASKED phone**, produced by `MaskPhone` at the source so no caller can leak a full number by
  forgetting.
- `Get(id)` — the §6.24 profile: identity, standing, lifetime aggregates (bookings, completions,
  cancellations with the rate precomputed, lifetime value, refunds, mean rating GIVEN), the saved
  addresses and the last `RecentBookingLimit` bookings. **This is the one place the full phone number
  is served**; the operator has deliberately opened one record and the header reveals it on a further
  deliberate tap.
- `Block(BlockInput)` — one transaction: existence check → version CAS on `customer_admin_states` →
  standing upsert → `audit.Record`. A block with no trail is the failure the transaction prevents.

## Owns
`customer_admin_states` (current standing + the customer-mutation version token; absence = ACTIVE at
version 0; history is `audit_logs`). Queries in `db/queries/customer.sql`.

## Allowed Dependencies
`audit`, `money`, `storage(+sqlcgen)`, stdlib, `pgx`, `google/uuid`. No domain collaborators at all:
every read is SQL over tables other modules own, and the only write lands in this package's own
table.

## Forbidden Dependencies
`httpapi`/`huma`/`config`; the `ledger` Go package. Money attributes to a customer through
`ledger_entries.customer_id` read at the SQL level — the same read-only arrangement `ops` has — and
customerops never moves money.

## Contains
- `customerops.go` — `Service`, `NewService(pool)`, the errors (`ErrCustomerNotFound`,
  `ErrInvalidCursor`, `StaleVersionError`), the vocabularies (`Standing`, `BlockReason`, `Flag`) with
  their `AllX()` accessors for the drift test, the flag thresholds, `deriveFlags` and `MaskPhone`.
- `lookup.go` — `List`, the page-size bounds, and the base64 keyset cursor.
- `profile.go` — `Get` and its view types (`Profile`, `Stats`, `Address`, `Booking`).
- `standing.go` — `Block`, `standingForUpdate` (existence + CAS + before-image) and `staleStanding`.

## Business rules worth knowing
- **Blocking stops NEW bookings only** (§6.24). It deliberately does not touch `users.is_active` —
  that flag gates LOGIN, and a blocked customer must still be able to sign in to see the bookings
  they already have. Active bookings are untouched: a customer whose technician is already on the way
  must not have that job vanish because an operator blocked the account.
- **Flags are derived on every read, never stored.** A stored flag goes stale the moment the
  customer's next booking lands. `blocked` mirrors the standing; `vip`, `high_cancellation` and
  `repeated_refunds` come from the aggregates against the thresholds in `customerops.go`.
- **Two contract flags are never emitted**: `multiple_complaints` (no store — support tickets do not
  exist) and `payment_failures` (the gateway inbox holds events, not a per-customer failure count).
  Emitting a flag the data cannot support is worse than its absence, because an operator reads "no
  flag" as "no problem".
- **The list derives flags without refunds** (it does not read them), so `repeated_refunds` appears on
  the profile only. The list's job is to find the record, not to characterise it fully.

## Common Mistakes
- Serving the full phone from the list. `MaskPhone` is applied inside `List`, not by the caller,
  precisely so this cannot happen by omission.
- Writing to `users` to express a block — that is identity's aggregate, and the standing belongs in
  this package's own table with its own version token.
- Adding a `BlockReason` without the migration and the `internal/schema` drift-test case in the same
  change.
