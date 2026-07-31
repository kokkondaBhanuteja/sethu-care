# internal/ledger — CLAUDE.md

## Purpose
Owns the money (ROADMAP §6): revenue, cash custody/deposit, goodwill credits, and UPI collection/capture. Customers pay the COMPANY; technicians are salaried (money never flows company→technician per job). The ledger is **append-only** — enforced by a DB trigger, not convention: you never mutate a row, you write an offsetting one.

## Responsibilities
- `RecordCompletion` — the `booking.completed` consumer (idempotent): CASH → `CASH_CUSTODY`; UPI/ONLINE → a PENDING collection (revenue is NOT booked here); warranty (zero total) → nothing.
- `IssueFailureCredit` — the `booking.failed` consumer (idempotent): a `CREDIT_ISSUED` attached to the order.
- `RecordDeposit` — a technician hands in held cash (`CASH_DEPOSIT` offsets `CASH_CUSTODY`); takes `actorUserID` (for self-deposit, the technician's own id) and writes it onto the ledger row. `DepositOnBehalf` — the same action through the admin door: resolves the technician from the CUSTODY record, then records the ACCEPTING ADMIN as the ledger row's actor AND writes an `audit.Record` entry (action `CASH_DEPOSIT_ON_BEHALF`) naming that admin, in the SAME transaction as the ledger row (mirrors `RecordAdminCredit`) — the money row and its accountability record commit together or not at all. Both go through the shared unexported `recordDeposit` core (the no-custody/already-deposited/amount rules live there exactly once); only the admin path passes an `auditActorID` and gets the audit write.
- `ledger_entries.actor_user_id` (migration `00029_ledger_actor.sql`) is nullable, no CHECK (it's an FK to `users`, not an enum — no drift-test entry). Every row before this migration, and every REVENUE/CASH_CUSTODY/CREDIT_ISSUED/CREDIT_REDEEMED row going forward, stays NULL deliberately: those are system/webhook-driven, nobody to name. Only CASH_DEPOSIT rows populate it. **NULL means "not recorded" — never read it as "system" or "admin".**
- `CaptureUPIPayment` — the money-moved moment: marks the collection CAPTURED and books `REVENUE` atomically (idempotent).
- Reads: `Reconciliation`, `PositionForTechnician`, `PendingPayments`, `CollectionForBooking`; `DepositHistoryForTechnician` — the technician's own clearing log (ten most recent `CASH_DEPOSIT` rows, newest first: booking, amount, timestamp, `ReceivedByName`) so `/me/cash`'s outstanding figure is auditable, not merely asserted. `CashDeposit.ReceivedByName` comes from `ListTechnicianDeposits`'s LEFT JOIN on the actor; empty string for a NULL actor — never substitute "system" or "admin". `SetPaymentLink` persists the hosted link; `PaymentFactsForBooking` (`payment_facts.go`) — the admin console's payment panel: REVENUE row → paid (method/amount/time), else CASH_CUSTODY → cash paid at collection, else a pending collection (never reported as done), else not found.
- **Admin refunds** (`adminrefund.go`, driven by `internal/rescue`): `RecordAdminCredit` — one CREDIT_ISSUED against the booking's order (caller-minted `CreditID`), its audit trail entry and — for the refund screen — its idempotent-replay record in ONE transaction; `ReverseLatestCreditForBooking` — the undo-cancel's offsetting `CREDIT_REDEEMED` with `reverses_entry_id` (reversed=false when nothing stands, not an error); `CreditPositionForOrder` — issued/redeemed/outstanding.

## Owns
`ledger_entries`, `payments`, and the read view `technician_cash_position`.

## Allowed Dependencies
`booking` (billing consumes booking types — a documented, deliberate compile-time coupling), `audit` (the accountability trail for admin-decided money — refunds and `DepositOnBehalf` both write it in the same transaction as the ledger row), `money`, `storage` (+`sqlcgen`), stdlib, `pgx`, `google/uuid`.

## Forbidden Dependencies
`httpapi`/`huma`/`config` (never). It is a consumer, so nothing imports it back into a core.

## Contains
- `service.go` — `Service`, `NewService(pool)`; the methods above; `CashPosition`, `Collection`, `PendingPayment`, `CashDeposit`; errors `ErrBookingNotFound`, `ErrPaymentNotFound`, `ErrNoCustody`, `ErrNotYourCustody` (403), `ErrAlreadyDeposited` (409). Imports `internal/audit` for the `DepositOnBehalf` trail entry.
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
