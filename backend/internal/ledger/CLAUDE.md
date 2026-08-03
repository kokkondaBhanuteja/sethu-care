# internal/ledger — CLAUDE.md

## Purpose
Owns the money (ROADMAP §6): revenue, cash custody/deposit, goodwill credits, and UPI collection/capture. Customers pay the COMPANY; technicians are salaried (money never flows company→technician per job). The ledger is **append-only** — enforced by a DB trigger, not convention: you never mutate a row, you write an offsetting one.

## Responsibilities
- `RecordCompletion` — the `booking.completed` consumer (idempotent): CASH → `CASH_CUSTODY`; UPI/ONLINE → a PENDING collection (revenue is NOT booked here); warranty (zero total) → nothing.
- `IssueFailureCredit` — the `booking.failed` consumer (idempotent): a `CREDIT_ISSUED` attached to the order.
- `RecordDeposit` — a technician hands in held cash (`CASH_DEPOSIT` offsets `CASH_CUSTODY`); takes `actorUserID` (for self-deposit, the technician's own id) and writes it onto the ledger row. `DepositOnBehalf` — the same action through the admin door: resolves the technician from the CUSTODY record, then records the ACCEPTING ADMIN as the ledger row's actor AND writes an `audit.Record` entry (action `CASH_DEPOSIT_ON_BEHALF`) naming that admin, in the SAME transaction as the ledger row (mirrors `RecordAdminCredit`) — the money row and its accountability record commit together or not at all. Both go through the shared unexported `recordDeposit` core (the no-custody/already-deposited/amount rules live there exactly once); only the admin path passes an `auditActorID` and gets the audit write.
- `ledger_entries.actor_user_id` (migration `00029_ledger_actor.sql`) is nullable, no CHECK (it's an FK to `users`, not an enum — no drift-test entry). Every row before this migration, and every REVENUE/CASH_CUSTODY/CREDIT_ISSUED/CREDIT_REDEEMED row going forward, stays NULL deliberately: those are system/webhook-driven, nobody to name. Only CASH_DEPOSIT rows populate it. **NULL means "not recorded" — never read it as "system" or "admin".**
- `CaptureUPIPayment` — the money-moved moment: marks the collection CAPTURED and books `REVENUE` atomically (idempotent). **Slice C2** (`docs/superpowers/specs/2026-08-01-appliance-store-design.md`) made this tolerant of a collection with NO booking: `payments.booking_id` is nullable now (`00032_product_orders.sql`), and the paying customer's id for the REVENUE row comes from the booking when there is one, else straight from `orders.customer_id` via the new `GetOrderCustomer` query — the SAME method, unchanged signature, serves a service order's payment and a product order's alike. It also now calls `MarkOrderPaid` in the same transaction — the first writer `orders.status` has ever had (previously dead code: nothing set it, nothing read it). This applies to EVERY captured payment, service or product, because "the order is paid" is equally true either way; it does not change any existing REVENUE-booking behaviour, and no prior test asserted `orders.status` stayed PENDING.
- **`ledger_entries_one_revenue_per_order_idx`** (`00033_ledger_revenue_unique.sql`, C2 review) is a
  UNIQUE partial index on `(order_id) WHERE kind = 'REVENUE'` — the structural backstop behind
  `CompletionLedgerExists`. That check is check-then-insert: it stops a SEQUENTIAL redelivery
  (the gateway inbox dedupe and the Idempotency-Key both already stop those before they even reach
  here), but two GENUINELY CONCURRENT captures of the same reference can both pass the check before
  either commits. The index makes the second INSERT fail with a unique violation instead of both
  succeeding, and `CaptureUPIPayment` catches exactly that SQLSTATE (`23505`) and treats it as
  "someone else already booked this money", falling through to mark its own payment/order rows the
  same as the `alreadyBooked` branch. Applies identically to a service order's booking payment and
  a product order's checkout payment — both go through this ONE function.
  **The REVENUE insert runs inside a `tx.Begin(ctx)` SAVEPOINT, not the outer transaction
  directly** — Postgres aborts the WHOLE transaction on any failed statement, not just the one
  that failed, so without a savepoint to roll back to, the unique-violation catch above would still
  leave `MarkPaymentCaptured`/`MarkOrderPaid` failing with an unrelated "current transaction is
  aborted" error. `TestCaptureUPIPaymentIsSafeUnderConcurrentDelivery` (`capture_concurrency_test.go`)
  caught exactly this the first time it ran at real concurrency (40 goroutines; 8 was too few to
  reliably force the race on a fast local Postgres and passed by accident) — worth remembering
  before "simplifying" this back to a bare `InsertLedgerEntry` call.
- Reads: `Reconciliation`, `PositionForTechnician`, `PendingPayments`, `CollectionForBooking`; `DepositHistoryForTechnician` — the technician's own clearing log (ten most recent `CASH_DEPOSIT` rows, newest first: booking, amount, timestamp, `ReceivedByName`) so `/me/cash`'s outstanding figure is auditable, not merely asserted. `CashDeposit.ReceivedByName` comes from `ListTechnicianDeposits`'s LEFT JOIN on the actor; empty string for a NULL actor — never substitute "system" or "admin". `SetPaymentLink` persists the hosted link; `PaymentFactsForBooking` (`payment_facts.go`) — the admin console's payment panel: REVENUE row → paid (method/amount/time), else CASH_CUSTODY → cash paid at collection, else a pending collection (never reported as done), else not found. `PendingPayment.BookingID` is now `*uuid.UUID` (nil for a product order's collection — `PendingPayment.OrderID` is always present either way, so the ops queue can tell the two apart without a second lookup).
- **Product orders (slice C2)** — `OpenProductOrderPayment(ctx, orderID, amount, customerID)` opens (or idempotently returns) a UPI collection for a PRODUCT order, the booking-less counterpart of `RecordCompletion`'s own UPI branch; `ProductPaymentForOrder(ctx, orderID)` reads it back. Both return `ProductPayment` (`Collection`'s counterpart with no `BookingID`/`TechnicianID` — a product order has neither), keeping `Collection` itself, and every existing caller of `CollectionForBooking`, completely unchanged. `internal/httpapi`'s `OrderHandler` (not this package) is what opens the Razorpay link and calls `SetPaymentLink` — the identical shape `PaymentHandler` already uses for a booking's collection.
- **Admin refunds** (`adminrefund.go`, driven by `internal/rescue`): `RecordAdminCredit` — one CREDIT_ISSUED against the booking's order (caller-minted `CreditID`), its audit trail entry and — for the refund screen — its idempotent-replay record in ONE transaction; `ReverseLatestCreditForBooking` — the undo-cancel's offsetting `CREDIT_REDEEMED` with `reverses_entry_id` (reversed=false when nothing stands, not an error); `CreditPositionForOrder` — issued/redeemed/outstanding.
- **Fulfilment trigger + out-of-stock refund (slice C3 — `service.go`)**: `CaptureUPIPayment`,
  immediately after `MarkOrderPaid`, writes an `order.paid` (`internal/topics`) outbox event in
  the SAME transaction WHEN `payment.BookingID == nil` — the existing "this is a product order's
  collection" signal this function already reads for the REVENUE row's customer id, reused rather
  than importing `internal/order`/`internal/catalog` to decide how a product gets fulfilled
  (ledger must not know that). `internal/app`'s consumer claims the order's units
  (`catalog.ClaimUnits`) or, on `catalog.ErrOutOfStock`, calls `RecordOutOfStockRefund(ctx,
  orderID, customerID, amount)`: one CREDIT_ISSUED (idempotent via the SAME `CreditExistsForOrder`
  guard `IssueFailureCredit` uses) plus `MarkOrderRefunded` (`orders.status: PAID → REFUNDED`,
  guarded the same idempotent way `MarkOrderPaid` is), in one transaction. **This is NOT an
  automated Razorpay refund** — `internal/razorpay` exposes only `CreatePaymentLink`/
  `VerifyWebhook`, no refund call (see that package's own CLAUDE.md) — it only makes the money
  visible and the order state ops can act on; a human must still process the actual refund from
  the Razorpay dashboard against the order's payment reference.

- **Return credits (slice C4 — `returncredit.go`)**: `RecordReturnCredit(ctx, tx sqlcgen.DBTX,
  ReturnCredit{ReturnID, OrderID, CustomerID, Amount, Memo})`. **A package-level function taking
  the CALLER'S transaction, not a `*Service` method** — the one write in this package shaped that
  way, mirroring `audit.Record` rather than `RecordAdminCredit`. `internal/returns`' collect step
  has to stamp `product_units.returned_at`, write this credit and mark the order REFUNDED in ONE
  transaction: a credit that lands without the stamp refunds a customer for an appliance the
  system still believes they own, and the append-only trigger means that row can only be offset,
  never removed. A `*Service` method opening its own `storage.InTx` cannot join a caller's
  transaction, so it could not give that guarantee. **Money stays owned here all the same** —
  `internal/returns` never touches `ledger_entries` itself.
  - **Idempotency is keyed to the RETURN, not the order** (`ledger_entries.return_id` +
    `ledger_entries_one_credit_per_return_idx`, `00039_appliance_returns.sql`). Do **not** reuse
    `CreditExistsForOrder` for it: that guard is `WHERE order_id = $1 AND kind = 'CREDIT_ISSUED'`,
    already shared by `IssueFailureCredit` and `RecordOutOfStockRefund`, so on an order that
    already carries a goodwill or out-of-stock credit it reports "already credited" and the return
    credit is **silently skipped** — deterministically, at one return per order.
    `internal/returns`' `TestReturnCreditIsNotSkippedWhenTheOrderAlreadyHasAGoodwillCredit` pins
    this. There is therefore **no existence check in Go in front of the insert at all**; the unique
    index is the whole guarantee.
  - **No new `EntryKind`, and no savepoint.** `EntryCreditIssued`'s own doc already says "we owe
    the customer (a refund, or an apology…)", and `return_id IS NOT NULL` carries the distinction a
    new value would cost a constant, a CHECK, a drift entry and three `exhaustive` switches to
    express. Sign is POSITIVE, matching `IssueFailureCredit`/`RecordAdminCredit`. The savepoint
    `CaptureUPIPayment` needs is deliberately absent here: there the unique violation is an
    EXPECTED outcome of a check-then-act guard two concurrent captures can both pass, whereas the
    caller here holds `FOR UPDATE` on both the order row and the return row before reaching the
    insert, so a violation would mean a genuine bug and aborting the transaction is the right
    answer to it.
  - *Known consequence to watch:* `CreditPositionForOrder` sums ALL `CREDIT_ISSUED` rows, so an
    order carrying both a goodwill credit and a return credit shows the sum as "already refunded"
    on the admin refund screen. If that number starts lying in practice, a separate `EntryKind` is
    the honest fix — not a filter bolted onto that one query.

## Owns
`ledger_entries`, `payments`, and the read view `technician_cash_position`.

## Allowed Dependencies
`booking` (billing consumes booking types — a documented, deliberate compile-time coupling), `audit` (the accountability trail for admin-decided money — refunds and `DepositOnBehalf` both write it in the same transaction as the ledger row), `money`, `storage` (+`sqlcgen`), `topics` (a pure leaf — `order.paid`'s outbox insert), stdlib, `pgx`, `google/uuid`. Reads `orders.customer_id` directly via `sqlcgen` for a product order's collection — no import of `internal/order` needed for that (a raw query is enough; nothing here needs `order.Service`'s domain types), and the same reasoning covers `MarkOrderRefunded` (slice C3).

## Forbidden Dependencies
`httpapi`/`huma`/`config` (never). It is a consumer, so nothing imports it back into a core.

## Contains
- `service.go` — `Service`, `NewService(pool)`; the methods above; `CashPosition`, `Collection`, `ProductPayment`, `PendingPayment`, `CashDeposit`; errors `ErrBookingNotFound`, `ErrPaymentNotFound`, `ErrNoCustody`, `ErrNotYourCustody` (403), `ErrAlreadyDeposited` (409). Imports `internal/audit` for the `DepositOnBehalf` trail entry. `paymentReference(bookingID)`/`orderPaymentReference(orderID)` are the two deterministic reference derivations (`SC`.../`SP`... prefixes) — different prefixes only so a reference in a log line reads as which kind of purchase it is; idempotency reasons identically for both.
- `returncredit.go` — slice C4. `ReturnCredit`, `RecordReturnCredit(ctx, tx, credit)` (see
  Responsibilities). The ONLY function in this package that writes with a transaction it did not
  open.
- `enums.go` — `EntryKind` (REVENUE/CASH_CUSTODY/CASH_DEPOSIT/CREDIT_ISSUED/CREDIT_REDEEMED, with `AttachesToOrder`/`IsCash`), `PaymentMethod` (UPI/CASH/ONLINE), `PaymentStatus` (PENDING/CAPTURED). Full enum pattern + DB CHECK + drift test.

## Examples
```go
led := ledger.NewService(pool)
// booking.completed consumer:
err := led.RecordCompletion(ctx, bookingID, ledger.PaymentCash) // idempotent
// PSP webhook / admin confirm:
err = led.CaptureUPIPayment(ctx, reference, providerRef)        // books REVENUE + marks CAPTURED atomically
```

## Best Practices
- Consumers must be idempotent — every write is guarded (`CompletionLedgerExists`, `CreditExistsForOrder`, `DepositExistsForBooking`) so at-least-once redelivery is harmless.
- Corrections are offsetting entries, never UPDATE/DELETE (the `forbid_mutation` trigger rejects them).
- Multi-write moves (capture = REVENUE + mark-captured) go through `storage.InTx`.
- Money attaches at the right level: REVENUE/credits → order, cash custody/deposit → booking (the DB CHECK enforces the same split `EntryKind.AttachesToOrder` encodes).

## Common Mistakes
- Booking REVENUE at completion time for UPI — revenue is booked only when the money lands (`CaptureUPIPayment`).
- Recording cash custody for a UPI job (the money never touches the technician — a contradiction `IsCash` guards).
- Trying to "fix" a row by mutation instead of an offsetting entry.
