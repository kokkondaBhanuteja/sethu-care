# C4 — Returns and refunds

**Status:** design approved 2026-08-03 · closes `docs/superpowers/specs/2026-08-01-appliance-store-design.md`

Two independent designs were commissioned for this slice, one from the product side and one from
the correctness side. They agreed on the two decisions that matter most, disagreed on one, and
that disagreement turned out to be a policy question rather than a technical one. This records
what was decided and why.

## The spec paragraph this replaces

The appliance-store design said:

> A returned unit is released back to stock — `sold_at` and `owner_user_id` cleared, warranty
> voided — and the ledger records the reversal.

**Do not implement that sentence.** It is not merely dishonest about condition; taken literally it
is an outage:

- `order_item_units_unit_unique UNIQUE (product_unit_id)` (`00034:38`) means a unit that has ever
  been sold cannot be linked to a second order line.
- `ClaimUnsoldProductUnits` orders by `created_at` over a partial index on `sold_at IS NULL`
  (`00036`), so a released unit — one of the OLDEST rows — is claimed **before** every carton in
  the warehouse. Not an edge case. The default.
- `internal/catalog/fulfilment.go:205` wraps an `InsertOrderItemUnit` failure as a generic error,
  not `ErrOutOfStock`, so the claim transaction rolls back down a path that never reaches
  `RecordOutOfStockRefund`.

Net effect: one return makes that serial permanently unclaimable *and* first in line, so the next
buyer of that model has their payment captured and their claim fail, with no refund path. A single
returned unit poisons a model indefinitely.

## Decisions

### 1. Ops-only. There is no customer return request.

`ROADMAP.md:584` already ruled it: *"No returns automation — ops handles returns by hand until
volume proves it hurts."* The code agrees — `internal/httpapi/orders.go` registers exactly two
customer operations, `checkout` and `getOrder`. There is no `GET /me/orders`, so a customer cannot
list their own purchases at all. A customer-initiated return would mean building purchase history,
a request form, a status tracker, push copy and three locales, for a store selling single digits a
month.

It is also the wrong conversation to automate. SETHU manufactures and services these appliances,
so "it isn't draining" is a service visit, not an RMA — and a form cannot tell those apart.

**Ops-only must not mean invisible.** The customer sees two notifications (approved: "we'll collect
it, ₹X back after pickup"; paid: "₹X refunded to your original payment method") and
`orders.status = REFUNDED` on the order they can already fetch. `OrderPaymentScreen` already
understands that value. Two templates, no new screen.

### 2. A returned unit does NOT go back into sellable stock.

This was the one disagreement. The correctness design proposed making resale legal — drop
`order_item_units_unit_unique`, replace it with a partial unique index on `returned_at IS NULL`,
clear `sold_at`/`owner_user_id`/`warranty_expires_at`, and replace
`bookings_product_unit_id_unique_idx` with one keyed to the sale rather than the serial. It named
this as its own leading uncertainty: *"ask whether a returned washing machine goes back on the
shelf with the same serial number. One sentence from ops decides which of two incompatible schemas
C4 ships."*

Nobody has answered that question, so C4 takes the reversible direction:

```sql
ALTER TABLE product_units ADD COLUMN returned_at TIMESTAMPTZ;
ALTER TABLE product_units ADD CONSTRAINT product_units_returned_units_were_sold
  CHECK (returned_at IS NULL OR sold_at IS NOT NULL);
```

`sold_at`, `owner_user_id` and `warranty_expires_at` are **left intact**. The unit drops out of the
claim pool for free (the query already filters `sold_at IS NULL`), the sale record survives as
evidence, no index changes, no poison pill, and neither existing uniqueness constraint has to be
loosened.

No `condition` enum. NEW/OPEN_BOX/REFURBISHED is a *judgement* requiring open-box pricing nobody
has set, and every value but NEW would be unreachable. `returned_at` is a *fact*.

**The accepted cost, recorded honestly:** every return becomes dead inventory. A boxed refrigerator
that came back untouched is genuinely worth full price, and `serial_number UNIQUE` means ops cannot
re-receive it under a new serial. If the first returns skew towards never-delivered or unopened
`WRONG_ITEM`, an explicit admin restock action earns its place — and should then be designed
together with a `product_unit_sales` table, not bolted onto `product_units`.

### 3. The warranty is extinguished by fact, not by erasure.

`warranty_expires_at` is denormalised deliberately as "a fact about the SALE". The sale was
reversed, so the *entitlement* is gone — but nulling the column destroys the evidence that the
first buyer ever had one. Entitlement is therefore resolved as
`warranty_expires_at > now() AND returned_at IS NULL AND owner_user_id = <the booking's customer>`.
That last clause is worth adding regardless: nothing checks ownership today.

### 4. No automated Razorpay refund. Record the one ops performed.

Both designs reached this independently, which is the strongest signal in either document.

`internal/razorpay` has no refund call, and `razorpay_webhook.go` handles `payment_link.paid`
only — there is **no refund webhook consumer**. Automating the call would mean writing "REFUNDED"
on an API acknowledgement rather than on money having moved, which is exactly the mistake
`CaptureUPIPayment` refuses on the way in: *"we do NOT book REVENUE here — the money is not ours
until it lands."* Symmetry demands we not book a refund until the money has left. Add to that an
at-least-once outbox with no backoff ceiling driving a non-idempotent money-out call, and
Razorpay's own `pending → processed` settlement lag, and the failure mode is refunding twice with
no reversal path.

So the return row carries `refund_provider_reference` and `refund_paid_at`, with a CHECK that one
cannot be set without the other. **The app records evidence, not an assertion.** An admin closes
the return by pasting the Razorpay refund id.

The opposite failure — we record REFUNDED and Razorpay never paid — is the one that actually hurts
customers, and it is live today: the C3 runbook admits *"a customer's money sits unrefunded until
an operator runs this query — nothing pages anyone"*. C4 closes that with an ops listing of returns
awaiting payout and an alert when one sits unpaid past 48h. `alerts.subject_kind = 'ORDER'` already
exists (`00038`), so that is one new `Kind`, not new machinery.

**A refund does not belong in the outbox.** At-least-once with unbounded retry is safe for
idempotent DB writes and catastrophic for external money movement. The `appliance.returned` event
*does* go through the outbox — it carries notification only, which is idempotent.

### 5. Ledger idempotency is keyed to the RETURN, not the order.

`CreditExistsForOrder` is `WHERE order_id = $1 AND kind = 'CREDIT_ISSUED'` — order-grained, and
already doing double duty for `IssueFailureCredit` and `RecordOutOfStockRefund`. An order that
already carries a goodwill or out-of-stock credit would have its return credit **silently
skipped**. This is the defect in the obvious implementation, and it bites even at one return per
order.

```sql
ALTER TABLE ledger_entries ADD COLUMN return_id UUID REFERENCES order_returns (id) ON DELETE RESTRICT;
CREATE UNIQUE INDEX ledger_entries_one_credit_per_return_idx
    ON ledger_entries (return_id) WHERE kind = 'CREDIT_ISSUED' AND return_id IS NOT NULL;
```

This is `00033`'s lesson applied at the right grain: make it structural, not check-then-act.

**No new `EntryKind`.** `EntryCreditIssued`'s own doc already says "we owe the customer (a refund,
or an apology…)". A new value costs a Go constant, a DB CHECK, a drift-test entry and three
`exhaustive` switches for a distinction `return_id IS NOT NULL` already carries. Sign is
**positive**, matching `IssueFailureCredit` and `RecordAdminCredit`.

*Known consequence to watch:* `CreditPositionForOrder` sums all `CREDIT_ISSUED` rows, so an order
carrying both a goodwill credit and a return credit will show the sum as "already refunded" on the
admin refund screen. If that number starts lying in practice, a separate `EntryKind` is the honest
fix.

### 6. Full refunds only.

`orders.total_paise`, in full. No partial, no proration, no restocking fee — that is a pricing
policy nobody has set and that has never been disclosed at checkout, and at this volume its entire
revenue is a rounding error against the goodwill and the code.

**The delivery-and-install visit is not separately refunded because it was never separately
charged.** C3 books it at zero. Deducting for "the install we performed" would invent a charge the
customer was never shown.

Because refunds are whole-order, `orders.status = REFUNDED` means what it says and no
`PARTIALLY_REFUNDED` state is needed — which is correct, since that would put a derived fact in a
mutable column, the exact drift `00008`'s header exists to prevent.

### 7. Two kinds of return, one record.

**Paid but never delivered** is a cancellation: no pickup, cancel the delivery booking if C3
already created it, straight to refund.

**Delivered and installed** requires physical collection before any money moves. Collection is a
booking — a seeded `appliance-pickup` service, `assignment_mode = MANUAL`, variant priced at zero.
ROADMAP §4.5 already classes that work as manual assignment. The payoff is that the dual-OTP core
becomes proof of collection for free: the customer shares the completion code when the technician
takes the machine away, and **that completion is what stamps `returned_at` and releases the
refund**.

The pickup booking must **not** carry `product_unit_id` — `bookings_product_unit_id_unique_idx`
(`00035`) permits one booking per unit and the delivery booking holds it. Zero pricing comes from
the seeded variant instead, so C4 does not touch that index.

Ops also gets a manual "mark collected" action: `booking.Create`'s serviceability gate is
short-circuited by `ProductUnitID`, so C3 can deliver outside coverage where a pickup booking would
be refused, and some customers will simply drop the unit at the workshop.

### 8. The return window is a warning, not a constraint.

7 days from install completion, not from payment — a customer who waited three weeks for delivery
has not burned their window. It is a warning in the admin UI and a recorded `reason_code`, **not a
DB CHECK**: a manufacturer servicing its own product will always make exceptions, and refusing at
the database only teaches ops to lie in the reason field.

## Schema

```sql
CREATE TABLE order_returns (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES orders (id) ON DELETE RESTRICT,
  status TEXT NOT NULL CHECK (status IN
    ('REQUESTED','APPROVED','COLLECTED','REFUNDED','REJECTED','CANCELLED')),
  reason_code TEXT NOT NULL CHECK (reason_code IN
    ('DAMAGED_IN_TRANSIT','WRONG_ITEM','DEFECTIVE','CHANGED_MIND','NOT_AS_DESCRIBED')),
  notes TEXT NOT NULL DEFAULT '',
  refund_amount_paise BIGINT NOT NULL CHECK (refund_amount_paise > 0),
  opened_by_user_id  UUID NOT NULL REFERENCES users (id),
  decided_by_user_id UUID REFERENCES users (id),
  pickup_booking_id  UUID REFERENCES bookings (id),
  refund_provider_reference TEXT NOT NULL DEFAULT '',
  refund_paid_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  version INTEGER NOT NULL DEFAULT 1,
  CONSTRAINT order_returns_paid_refunds_carry_evidence
    CHECK (refund_paid_at IS NULL OR refund_provider_reference <> '')
);

CREATE UNIQUE INDEX order_returns_one_open_per_order
  ON order_returns (order_id) WHERE status NOT IN ('REJECTED','CANCELLED');

CREATE UNIQUE INDEX order_returns_provider_refund_idx
  ON order_returns (refund_provider_reference) WHERE refund_provider_reference <> '';
```

Per **order**, not per unit: partial-line returns immediately require partial refunds, which are
excluded, and one product order is one appliance in practice. `refund_amount_paise` is captured at
decision time rather than read live, the same reasoning as `order_items.unit_price_paise`.

Both enums are TEXT + CHECK + Go constants + `internal/schema/drift_test.go` entries, in one PR.

## States

| From → To | Actor | Side effects, one transaction each |
|---|---|---|
| — → `REQUESTED` | admin | `audit.Record`; `Idempotency-Key` replay via `ReplayAdminAction` |
| `REQUESTED` → `REJECTED` | admin | reason required; audit |
| `REQUESTED` → `APPROVED` | admin | create pickup booking + `CONFIRM` (delivered), or `booking.Apply(CANCEL)` on the delivery booking (not delivered); notify customer |
| `APPROVED` → `COLLECTED` | **the system** — the pickup booking's `booking.completed` event, or an admin override | stamp `product_units.returned_at`; `CREDIT_ISSUED` keyed to the return; `MarkOrderRefunded` |
| `COLLECTED` → `REFUNDED` | admin | requires `refund_provider_reference`; notify customer |
| any open → `CANCELLED` | admin | the customer changed their mind about changing their mind |

The customer moves nothing.

**The approve transaction takes `LockOrderForClaim` first** — the same `SELECT … FOR UPDATE` C3
established. A return and a claim must serialise on the same object, or a return can interleave
with a redelivered `order.paid`.

**One ordering hazard to handle explicitly:** if the delivery booking is still live when the return
is approved (a customer refusing the appliance at the door), it must be cancelled, and that is a
separate transaction in the `appliance.returned` consumer. Between the two, a technician's app can
show "deliver this serial" for a unit that is being returned. The approve step therefore refuses to
create a pickup booking while the delivery booking is non-terminal, and routes that case to the
cancel path instead.

Placement: a new **consumer** package `internal/returns` — it must reach `booking`, `ledger`,
`audit`, `alert` and `notifications`, so it can never be a core (depguard
`cores-must-not-import-consumers`).

## The two reconciliation queries

Over-refund. **Not an invariant — a review query**, and the distinction matters. §5 accepts that
`CREDIT_ISSUED` carries both goodwill credits and return credits, so an order holding both is
over-credited against its own revenue by construction and this query would flag it. That is
currently unreachable — `IssueFailureCredit` and `RecordAdminCredit` are keyed to a *booking's*
order, and C3's delivery-and-install booking creates its own SERVICE order distinct from the
PRODUCT order, so a product order carries at most one credit today. Treat a row here as "look at
this", not as "the ledger is corrupt", and do not wire it to an alert without first splitting the
kinds:

```sql
SELECT order_id FROM ledger_entries WHERE order_id IS NOT NULL GROUP BY order_id
HAVING COALESCE(SUM(amount_paise) FILTER (WHERE kind='REVENUE'),0)
     - COALESCE(SUM(amount_paise) FILTER (WHERE kind='CREDIT_ISSUED'),0)
     + COALESCE(SUM(amount_paise) FILTER (WHERE kind='CREDIT_REDEEMED'),0) < 0;
```

Money promised but not sent — the manual-refund gap:

```sql
SELECT id, order_id, refund_amount_paise, updated_at FROM order_returns
 WHERE status = 'COLLECTED' ORDER BY updated_at;
```

## Tests that would actually catch a regression

1. `TestCollectReturnIsSafeUnderConcurrentCollections` — 40 goroutines; exactly one
   `CREDIT_ISSUED`, one `returned_at` stamp, 39 × `ErrAlreadyReturned`. **Collect, not Approve** —
   the States table above puts the ledger insert and the `returned_at` stamp on
   `APPROVED → COLLECTED`, and `REQUESTED → APPROVED` moves nothing, so there is no money race to
   protect at approve time. The first draft of this list named it for the wrong transition.
2. `TestReturnAndConcurrentClaimNeverShareAUnit` — return unit *U* while N goroutines claim the
   same model; assert no deadlock and *U* is never both.
3. `TestRedeliveredReturnEventCreditsOnce` — replay 5×; one credit, one audit row.
4. `TestReturnCreditIsNotSkippedWhenTheOrderAlreadyHasAGoodwillCredit` — the `CreditExistsForOrder`
   trap, pinned.
5. `TestCollectReturnRollsBackStockWhenTheLedgerInsertFails` — proves it is one transaction. Collect
   again, for the reason given under 1.
6. `TestRecordManualRefundRejectsADuplicateProviderReference` → 409.
7. `TestReturnedUnitIsNotClaimedByTheNextBuyer` — the poison-pill regression, pinned.
8. A `drift_test.go` case per new enum.

## Deliberately not built

Customer-facing return request UI or purchase history · automated Razorpay refunds · partial
refunds, restocking fees, prorated install charges · restock-to-sellable, `condition` enum,
open-box pricing · resale of a returned serial · exchange/replacement (ops does a return plus a new
order) · credit notes or GST documents (there is no invoicing anywhere in the system) · wallet or
store credit as a refund method · returns of service bookings · pickup slot selection (C3 excluded
delivery slots; a return cannot be more sophisticated than the delivery).

## Open question for the user

**Does a returned appliance go back on the shelf under the same serial number?** C4 assumes NO,
because that is the reversible direction. If the answer is yes, the schema above is not wrong but
is insufficient: resale additionally needs `order_item_units_unit_unique` replaced by a partial
index on live links, and `bookings_product_unit_id_unique_idx` re-keyed to the sale rather than the
serial — both of which also unblock the warranty-repair booking the appliance-store spec's own exit
criterion needs, and which is impossible today.
