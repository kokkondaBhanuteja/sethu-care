# internal/returns — CLAUDE.md

## Purpose
The appliance store's RETURN — slice C4
(`docs/superpowers/specs/2026-08-03-appliance-returns-design.md`). An appliance comes back, the
customer is credited, and `orders.status` becomes `REFUNDED`. Six states, and **the customer moves
none of them**.

**Ops-only, by decision.** `ROADMAP.md:584` already ruled "no returns automation — ops handles
returns by hand until volume proves it hurts", and `internal/httpapi` registers exactly two
customer order operations (`checkout`, `getOrder`) — there is no `GET /me/orders`, so a customer
cannot list a purchase to start a request from. It is also the wrong conversation to automate:
SETHU manufactures and services these appliances, so "it isn't draining" is a **service visit**,
not an RMA, and a form cannot tell those apart. Customer visibility comes from notifications plus
`orders.status = REFUNDED` on the order they can already fetch (a later slice).

## Responsibilities
- `Open(ctx, OpenInput{OrderID, ReasonCode, Notes, OpenedByUserID, IdempotencyKey})` →
  `REQUESTED`. Requires a **PRODUCT** order that is **PAID**; captures `refund_amount_paise` from
  `orders.total_paise` once, at this instant, and never re-reads it. `IdempotencyKey` is the
  operator's raw `Idempotency-Key` and is **optional** (empty = no replay record, the same way a nil
  `ReplayKeyID` is optional for `ledger.RecordAdminCredit`) — see §6 below.
- `Approve(ctx, returnID, adminID)` — `REQUESTED → APPROVED`. Refuses unless the order is still
  PAID. **Nothing moves here** — no credit, no `returned_at`, no order-status change.
- `Collect(ctx, CollectInput{ReturnID, CollectedByUserID})` — `APPROVED → COLLECTED`. **The one
  transition that moves data**, all in ONE `storage.InTx`: stamp `product_units.returned_at`,
  write the return-keyed `CREDIT_ISSUED`, `MarkOrderRefunded`, move the status, write the audit
  row. `CollectedByUserID` is nil on the normal path (the pickup booking's own completion — the
  actor is the SYSTEM); non-nil only for an admin override.
- `RecordManualRefund(ctx, returnID, adminID, providerReference)` — `COLLECTED → REFUNDED`.
  Records the refund an operator **already performed** in the Razorpay dashboard.
- `Reject(ctx, returnID, adminID, reason)` — `REQUESTED → REJECTED`, reason required.
  `Cancel(ctx, returnID, adminID)` — `REQUESTED`/`APPROVED` → `CANCELLED`.
- `Get(ctx, returnID)` — unscoped; every caller of this package is an operator.

## Owns
`order_returns` (migration `00039_appliance_returns.sql`), plus the `product_units.returned_at`
stamp and the `ledger_entries.return_id` key that migration adds.

## THE SIX THINGS THAT ARE LOAD-BEARING HERE

1. **A returned unit does NOT go back on the shelf.** `Collect` stamps `returned_at` and leaves
   `sold_at`, `owner_user_id` and `warranty_expires_at` **intact**. Leaving `sold_at` set is what
   keeps the serial out of the claim pool for free — `ClaimUnsoldProductUnits` filters
   `sold_at IS NULL`. The older appliance-store spec's "released back to stock — `sold_at` and
   `owner_user_id` cleared, warranty voided" is an **outage** if implemented literally:
   `ClaimUnsoldProductUnits` orders by `created_at` (`00036`), so a released unit is one of the
   OLDEST rows and is claimed **before every carton in the warehouse**; then
   `order_item_units_unit_unique` (`00034`) refuses to link that serial to a second order line,
   and `internal/catalog/fulfilment.go` wraps that failure as a **generic error, not
   `ErrOutOfStock`**, so the claim rolls back down a path that never reaches
   `RecordOutOfStockRefund`. One return poisons that model indefinitely.
   `TestReturnedUnitIsNotClaimedByTheNextBuyer` pins this; against the released-unit
   implementation it fails with the literal `order_item_units_unit_unique` duplicate-key error.
   **The accepted cost:** every return is dead inventory, and `serial_number UNIQUE` means ops
   cannot re-receive it under a new serial. An explicit restock action should be designed together
   with a `product_unit_sales` table, never bolted onto `product_units`.
2. **The warranty is extinguished by fact, not by erasure.** `warranty_expires_at` is documented in
   `00005` as "a fact about the SALE"; nulling it destroys the evidence the first buyer ever had
   one. Entitlement is `warranty_expires_at > now() AND returned_at IS NULL AND owner_user_id =
   <the claimant>`. **Nothing checks that last clause today** — worth adding regardless.
3. **Ledger idempotency is keyed to the RETURN, not the order.** `ledger.CreditExistsForOrder` is
   `WHERE order_id = $1 AND kind = 'CREDIT_ISSUED'` and already does double duty for
   `IssueFailureCredit` and `RecordOutOfStockRefund`. Reusing it here **silently skips** the return
   credit on an order that already carries a goodwill or out-of-stock credit — deterministically,
   at one return per order. So there is **no existence check in Go at all**:
   `ledger_entries_one_credit_per_return_idx` is the whole guarantee.
   `TestReturnCreditIsNotSkippedWhenTheOrderAlreadyHasAGoodwillCredit` pins it.
   *Known consequence:* `ledger.CreditPositionForOrder` sums ALL `CREDIT_ISSUED` rows, so an order
   carrying both a goodwill and a return credit shows the sum as "already refunded" on the admin
   refund screen. If that number starts lying, a separate `EntryKind` is the honest fix.
4. **Lock order is fixed: `orders` FIRST, then `order_returns`.** `lockOrderThenReturn` is the only
   place both locks are taken, precisely so nobody can reverse them. The order-row lock is the
   SAME `SELECT … FOR UPDATE` `catalog.ClaimUnits` takes (`LockOrderForClaim`): a return and a
   claim must serialise on one object, or a return can interleave with a redelivered `order.paid`
   stamping a fresh owner and warranty on the very serial being returned.
5. **Double collection is guarded by a DB predicate, not a Go check.**
   `MarkOrderUnitsReturned`'s `WHERE returned_at IS NULL` either stamps rows or returns none,
   atomically. Zero rows → `ErrAlreadyReturned`. The status switch reaches the same answer first
   on every path this slice can reach (both transactions serialise on the order row), and both
   raise the SAME error deliberately, so no caller can come to depend on which fired.

6. **`Open`'s Idempotency-Key replay is NOT covered by `order_returns_one_open_per_order`.** That
   index is partial (`WHERE status NOT IN ('REJECTED','CANCELLED')`), so it forbids two LIVE
   returns and nothing more: open a return, reject it, and a retry of the FIRST request sails
   straight past the index and opens a second return for one operator intent. Only the replay
   record catches that, and `TestOpenReturnReplaysOneIdempotencyKey` drives exactly that sequence.
   The receipt (`OpenReceipt{ReturnID}`) is written with `audit.RecordAdminActionTx` **inside
   `Open`'s own transaction** — the discipline `ledger.RecordAdminCredit` follows — because a
   receipt that commits separately either names a return that rolled back or is missing for one
   that committed. The LOOKUP is outside the transaction (matching `rescue`'s `replayInto`): two
   SIMULTANEOUS requests under one key can both reach the insert, and the one-open-per-order index
   is what makes the loser fail safely with `ErrReturnAlreadyOpen`. A replay hands back the return
   **as it stands now**, re-read, not a snapshot of how it was opened. The key is derived against
   the ORDER (`audit.ActionKeyID("RETURN_OPEN", orderID, key)`) because the return does not exist
   yet to be named — which is why `OpenInput` takes the RAW key, unlike `rescue`, where the caller
   already holds the subject id.

## No automated Razorpay refund — ever, from here
`internal/razorpay` exposes `CreatePaymentLink` and `VerifyWebhook` only; `razorpay_webhook.go`
consumes `payment_link.paid` and there is **no refund webhook consumer**. Automating the call would
write "REFUNDED" on an API acknowledgement rather than on money having moved — the mistake
`ledger.CaptureUPIPayment` refuses on the way in ("we do NOT book REVENUE here — the money is not
ours until it lands"). Add an at-least-once outbox with no backoff ceiling driving a non-idempotent
money-out call, plus Razorpay's `pending → processed` lag, and the failure mode is refunding twice
with no reversal path. **A refund does not belong in the outbox.** The `appliance.returned` event
does (a later slice) — it carries notification only, which is idempotent.

## Allowed Dependencies
`ledger` (`RecordReturnCredit`, tx-joining), `audit` (`Record` and `RecordAdminActionTx`, both
same-tx; `NewService`/`ReplayAdminAction`/`ActionKeyID`/`UnmarshalReceipt` for the lookup),
`order` (the `Kind`/
`Status` constants), `money`, `storage` (+`sqlcgen`), `pgx`/`pgxpool`, `google/uuid`, stdlib. Later
slices add `booking`, `alert`, `notifications`.

## Forbidden Dependencies
`httpapi`/`huma`/`config` (never). **This package is a CONSUMER**: it is named in `.golangci.yml`'s
`cores-must-not-import-consumers` deny list, so nothing in `order`/`identity`/`auth`/`catalog`/
`address`/`booking`/`push` may import it back.

## Contains
- `enums.go` — `Status` (6) and `ReasonCode` (5), UPPER_SNAKE, full `AllX()`/`Valid()`/`ParseX()`/
  `String()` pattern, drift-tested against the `order_returns` CHECKs in `internal/schema`.
  Legality of an EDGE lives in the Go switch, never in a DB CHECK — the same reasoning ROADMAP §7a
  records for `bookings.state`.
- `service.go` — `Service`/`NewService(pool)` (which also builds the `audit.Service` the replay
  lookup reads — not injected, so no wiring mistake can leave idempotency out), `Return`,
  `OpenInput`, `OpenReceipt`, `CollectInput`, the errors above, `decide` (the shared body of
  approve/reject/cancel), `lockOrderThenReturn`, `recordTrail`, `toReturn`.
- `service_test.go` — the design's numbered eight (minus the drift case, which lives in
  `internal/schema`), each documented with the failure mode of the naive implementation it pins,
  plus `TestOpenReturnReplaysOneIdempotencyKey` (§6 above). Two of the eight are named for the
  transition they actually exercise — `TestCollectReturnIsSafeUnderConcurrentCollections` and
  `TestCollectReturnRollsBackStockWhenTheLedgerInsertFails`. The design's first draft named both
  for **Approve**, which moves nothing at all; the ledger insert and the `returned_at` stamp are
  both on COLLECT, and the spec's test list has been corrected to match.

## Best Practices
- Every transaction here goes through `lockOrderThenReturn`. Do not open a return transaction that
  takes only one of the two locks, or takes them in the other order.
- The audit row is written with the CALLER'S tx, always. A trail entry for a collection that rolled
  back is worse than no trail.
- `CollectedByUserID` is nil for the system path. `audit` resolves that to `actor_kind = 'system'`,
  which is the truth — never substitute the technician or "admin".
- Adding a `Status` or `ReasonCode` means: constant + `AllX()` + migration CHECK + drift-test entry,
  in one PR.

## Common Mistakes
- Reaching for `ledger.CreditExistsForOrder` to make `Collect` idempotent (see §3 above).
- "Restoring" a returned unit to sellable stock (see §1).
- Nulling `warranty_expires_at` to void a warranty (see §2).
- Calling Razorpay for the refund, or putting a refund in the outbox.
- Adding a return-window CHECK to the database — the 7-day window is a WARNING in the admin UI and
  a recorded `reason_code`; refusing at the database only teaches ops to lie in the reason field.

## Deliberately not built (this slice or at all)
The HTTP surface, `api/openapi.yaml`, and any frontend · the pickup booking and its
`booking.completed` wiring · the `appliance.returned` outbox event and both customer notifications
· the ops listing of returns awaiting payout and the unpaid-past-48h alert (`alert.SubjectOrder`
already exists, so that is one new `Kind`, not new machinery) · customer-facing return request or
purchase history · automated Razorpay refunds · partial refunds, restocking fees, prorated install
charges · restock-to-sellable, a `condition` enum, open-box pricing · resale of a returned serial ·
exchange/replacement (ops does a return plus a new order) · credit notes or GST documents · wallet
or store credit as a refund method · returns of service bookings · pickup slot selection.

## The open question this slice is waiting on
**Does a returned appliance go back on the shelf under the same serial number?** C4 assumes NO,
because that is the reversible direction. If the answer turns out to be yes, the schema above is
not wrong but is insufficient: resale additionally needs `order_item_units_unit_unique` replaced by
a partial index on live links, and `bookings_product_unit_id_unique_idx` re-keyed to the sale
rather than the serial — both of which also unblock the warranty-repair booking that is impossible
today.
