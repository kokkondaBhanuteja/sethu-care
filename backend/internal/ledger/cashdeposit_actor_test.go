package ledger_test

import (
	"context"
	"errors"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/kokkondaBhanuteja/sethu-care/internal/audit"
	"github.com/kokkondaBhanuteja/sethu-care/internal/ledger"
	"github.com/kokkondaBhanuteja/sethu-care/internal/money"
	"github.com/kokkondaBhanuteja/sethu-care/internal/storage"
	"github.com/kokkondaBhanuteja/sethu-care/internal/storage/sqlcgen"
	"github.com/kokkondaBhanuteja/sethu-care/internal/storage/storagetest"
)

// A technician's self-deposit records THEM as the ledger row's actor. Reverting RecordDeposit
// to ignore its actorUserID parameter (or never writing the column at all) leaves actor_user_id
// NULL here, so this assertion fails on a revert.
func TestRecordDepositWritesTechnicianAsActor(t *testing.T) {
	pool := storagetest.NewPool(t, migrationsDir)
	ctx := context.Background()
	ledgerService := ledger.NewService(pool)

	bookingID, _, technicianID := seedCompletedBooking(t, pool, "800")
	if err := ledgerService.RecordCompletion(ctx, bookingID, ledger.PaymentCash); err != nil {
		t.Fatalf("RecordCompletion: %v", err)
	}

	if err := ledgerService.RecordDeposit(ctx, bookingID, technicianID, technicianID); err != nil {
		t.Fatalf("RecordDeposit: %v", err)
	}

	actor := actorForDeposit(t, pool, bookingID)
	if actor == nil || *actor != technicianID {
		t.Errorf("actor_user_id = %v, want %s (the depositing technician)", actor, technicianID)
	}
}

// An admin deposit-on-behalf records the ACCEPTING ADMIN — never the technician — as the
// ledger row's actor, and writes an audit_logs entry naming that admin in the same
// transaction as the ledger row. Reverting the actor plumbing fails the first assertion;
// reverting (or never adding) the audit.Record call — the exact gap this task exists to
// close — fails the second.
func TestDepositOnBehalfRecordsAdminActorAndAudit(t *testing.T) {
	pool := storagetest.NewPool(t, migrationsDir)
	ctx := context.Background()
	ledgerService := ledger.NewService(pool)

	bookingID, _, technicianID := seedCompletedBooking(t, pool, "800")
	if err := ledgerService.RecordCompletion(ctx, bookingID, ledger.PaymentCash); err != nil {
		t.Fatalf("RecordCompletion: %v", err)
	}

	adminID := uuid.New()
	exec(t, pool, "INSERT INTO users (id, phone, name, role) VALUES ($1, $2, 'Reception Admin', 'ADMIN')",
		adminID, "+9195"+adminID.String()[:8])

	if err := ledgerService.DepositOnBehalf(ctx, bookingID, adminID); err != nil {
		t.Fatalf("DepositOnBehalf: %v", err)
	}

	actor := actorForDeposit(t, pool, bookingID)
	if actor == nil || *actor != adminID {
		t.Errorf("actor_user_id = %v, want %s (the accepting admin, not the technician %s)", actor, adminID, technicianID)
	}

	var auditCount int
	if err := pool.QueryRow(ctx,
		`SELECT count(*) FROM audit_logs
		 WHERE entity_type = 'booking' AND entity_id = $1 AND action = 'CASH_DEPOSIT_ON_BEHALF'
		   AND actor_user_id = $2`, bookingID, adminID).
		Scan(&auditCount); err != nil {
		t.Fatalf("reading audit trail: %v", err)
	}
	if auditCount != 1 {
		t.Fatalf("audit_logs rows naming %s for CASH_DEPOSIT_ON_BEHALF = %d, want 1", adminID, auditCount)
	}
}

// This test proves the storage.InTx PRIMITIVE rolls back both statements when the second one
// fails — it does NOT exercise recordDeposit/DepositOnBehalf itself, so it gives no regression
// protection if a future refactor split the production method into two sequential transactions
// (that regression would only be caught by a test that calls the real method and observes a
// failure AFTER the ledger row would have been staged; see
// TestDepositOnBehalfWithUnknownAdminLeavesNoRows and the two rejection-path tests below for the
// closest we can get to that through the public API).
//
// DepositOnBehalf's own signature cannot be used to induce "audit fails, ledger already
// succeeded" cleanly: it deliberately threads ONE admin id into both writes (that is the whole
// point — one accountable actor, not two), so a bad id fails whichever of the two statements
// runs first (in production, that's the ledger insert — see the test below), not specifically
// the audit half.
//
// So this drives the exact two queries DepositOnBehalf composes — InsertLedgerEntry then
// audit.Record — through the same storage.InTx wrapper it uses, giving the ledger write a real
// admin id (so it succeeds) and the audit write a bogus one (so its actor_user_id FK fails
// after the ledger row is already staged in the transaction). That reproduces "ledger succeeded,
// then audit failed" at the SQL/transaction level, and proves the rollback undoes both — a
// necessary but not sufficient condition for the real method to be atomic.
func TestCashDepositLedgerAndAuditAreAtomic(t *testing.T) {
	pool := storagetest.NewPool(t, migrationsDir)
	ctx := context.Background()
	ledgerService := ledger.NewService(pool)

	bookingID, _, technicianID := seedCompletedBooking(t, pool, "800")
	if err := ledgerService.RecordCompletion(ctx, bookingID, ledger.PaymentCash); err != nil {
		t.Fatalf("RecordCompletion: %v", err)
	}

	realAdminID := uuid.New()
	exec(t, pool, "INSERT INTO users (id, phone, name, role) VALUES ($1, $2, 'Real Admin', 'ADMIN')",
		realAdminID, "+9196"+realAdminID.String()[:8])
	bogusAdminID := uuid.New() // never inserted into users — the audit_logs FK rejects it

	err := storage.InTx(ctx, pool, func(tx pgx.Tx) error {
		inTx := sqlcgen.New(tx)
		method := string(ledger.PaymentCash)
		if err := inTx.InsertLedgerEntry(ctx, sqlcgen.InsertLedgerEntryParams{
			Kind:         string(ledger.EntryCashDeposit),
			AmountPaise:  money.FromPaise(80000),
			BookingID:    &bookingID,
			TechnicianID: &technicianID,
			Method:       &method,
			Memo:         "cash deposited",
			ActorUserID:  &realAdminID,
		}); err != nil {
			return err
		}
		return audit.Record(ctx, tx, audit.Entry{
			ActorUserID: &bogusAdminID,
			Action:      "CASH_DEPOSIT_ON_BEHALF",
			EntityType:  "booking",
			EntityID:    bookingID,
		})
	})
	if err == nil {
		t.Fatal("expected the audit write to fail on the bogus actor's foreign key")
	}

	var ledgerCount, auditCount int
	if scanErr := pool.QueryRow(ctx,
		"SELECT count(*) FROM ledger_entries WHERE booking_id=$1 AND kind='CASH_DEPOSIT'", bookingID).
		Scan(&ledgerCount); scanErr != nil {
		t.Fatal(scanErr)
	}
	if scanErr := pool.QueryRow(ctx,
		"SELECT count(*) FROM audit_logs WHERE entity_id=$1 AND action='CASH_DEPOSIT_ON_BEHALF'", bookingID).
		Scan(&auditCount); scanErr != nil {
		t.Fatal(scanErr)
	}
	if ledgerCount != 0 {
		t.Errorf("ledger rows after the rolled-back audit write = %d, want 0 (the transaction must undo the ledger insert too)", ledgerCount)
	}
	if auditCount != 0 {
		t.Errorf("audit rows after the rolled-back write = %d, want 0", auditCount)
	}
}

// Driving the REAL DepositOnBehalf with an admin id that exists nowhere in users. In production
// recordDeposit issues InsertLedgerEntry BEFORE audit.Record, and ledger_entries.actor_user_id
// carries the same FK to users as audit_logs.actor_user_id — so this fails on the LEDGER
// statement, not the audit one. That makes this a WEAKER atomicity signal than it might look:
// a single statement is trivially atomic with or without a surrounding transaction, so this
// alone cannot tell "one transaction wrapping both writes" apart from "two sequential calls,
// each failing and returning before the next runs". It is still real coverage — it exercises the
// production method end to end and confirms a bogus actor leaves no partial state — just not
// proof that the SECOND statement failing would roll back the first.
func TestDepositOnBehalfWithUnknownAdminLeavesNoRows(t *testing.T) {
	pool := storagetest.NewPool(t, migrationsDir)
	ctx := context.Background()
	ledgerService := ledger.NewService(pool)

	bookingID, _, _ := seedCompletedBooking(t, pool, "800")
	if err := ledgerService.RecordCompletion(ctx, bookingID, ledger.PaymentCash); err != nil {
		t.Fatalf("RecordCompletion: %v", err)
	}

	bogusAdminID := uuid.New() // never inserted into users
	err := ledgerService.DepositOnBehalf(ctx, bookingID, bogusAdminID)
	if err == nil {
		t.Fatal("expected DepositOnBehalf to fail for an admin id that does not exist")
	}
	t.Logf("DepositOnBehalf with an unknown admin id failed as: %v", err)

	assertNoCashDepositRows(t, pool, bookingID)
}

// The REAL regression guard: calling DepositOnBehalf on a booking with no cash custody at all
// must be REJECTED (ErrNoCustody) by the existing guard, and must leave neither a ledger row nor
// an audit row — through the actual method, actual guard ordering. A refactor that moved the
// ledger insert ahead of this guard, or that let the audit write happen independently of it,
// would show up here as a stray row despite the rejection.
func TestDepositOnBehalfRejectedForNoCustodyLeavesNoRows(t *testing.T) {
	pool := storagetest.NewPool(t, migrationsDir)
	ctx := context.Background()
	ledgerService := ledger.NewService(pool)

	// No RecordCompletion(cash) call — the booking has no CASH_CUSTODY row to deposit against.
	bookingID, _, _ := seedCompletedBooking(t, pool, "800")

	adminID := uuid.New()
	exec(t, pool, "INSERT INTO users (id, phone, name, role) VALUES ($1, $2, 'Reception Admin', 'ADMIN')",
		adminID, "+9197"+adminID.String()[:8])

	if err := ledgerService.DepositOnBehalf(ctx, bookingID, adminID); !errors.Is(err, ledger.ErrNoCustody) {
		t.Fatalf("DepositOnBehalf on a booking with no custody = %v, want ErrNoCustody", err)
	}

	assertNoCashDepositRows(t, pool, bookingID)
}

// The other REAL regression guard: a SECOND DepositOnBehalf on an already-deposited booking must
// be REJECTED (ErrAlreadyDeposited) and must not add a second ledger row, a second audit row, or
// a partial pair of either — through the actual method. This is the closest available proof
// that a rejection after the first (successful) deposit has already committed cannot leave the
// second call's own writes half-applied.
func TestDepositOnBehalfRejectedWhenAlreadyDepositedLeavesNoExtraRows(t *testing.T) {
	pool := storagetest.NewPool(t, migrationsDir)
	ctx := context.Background()
	ledgerService := ledger.NewService(pool)

	bookingID, _, _ := seedCompletedBooking(t, pool, "800")
	if err := ledgerService.RecordCompletion(ctx, bookingID, ledger.PaymentCash); err != nil {
		t.Fatalf("RecordCompletion: %v", err)
	}

	adminID := uuid.New()
	exec(t, pool, "INSERT INTO users (id, phone, name, role) VALUES ($1, $2, 'Reception Admin', 'ADMIN')",
		adminID, "+9198"+adminID.String()[:8])

	if err := ledgerService.DepositOnBehalf(ctx, bookingID, adminID); err != nil {
		t.Fatalf("first DepositOnBehalf: %v", err)
	}
	ledgerCount, auditCount := cashDepositRowCounts(t, pool, bookingID)
	if ledgerCount != 1 || auditCount != 1 {
		t.Fatalf("after the first deposit: ledger=%d audit=%d, want exactly 1 each", ledgerCount, auditCount)
	}

	if err := ledgerService.DepositOnBehalf(ctx, bookingID, adminID); !errors.Is(err, ledger.ErrAlreadyDeposited) {
		t.Fatalf("second DepositOnBehalf = %v, want ErrAlreadyDeposited", err)
	}

	ledgerCount, auditCount = cashDepositRowCounts(t, pool, bookingID)
	if ledgerCount != 1 || auditCount != 1 {
		t.Errorf("after the rejected second deposit: ledger=%d audit=%d, want still exactly 1 each (no partial second write)",
			ledgerCount, auditCount)
	}
}

// cashDepositRowCounts returns how many CASH_DEPOSIT ledger rows and CASH_DEPOSIT_ON_BEHALF
// audit rows exist for a booking.
func cashDepositRowCounts(t *testing.T, pool *pgxpool.Pool, bookingID uuid.UUID) (ledgerCount, auditCount int) {
	t.Helper()
	ctx := context.Background()
	if err := pool.QueryRow(ctx,
		"SELECT count(*) FROM ledger_entries WHERE booking_id=$1 AND kind='CASH_DEPOSIT'", bookingID).
		Scan(&ledgerCount); err != nil {
		t.Fatalf("counting ledger rows: %v", err)
	}
	if err := pool.QueryRow(ctx,
		"SELECT count(*) FROM audit_logs WHERE entity_id=$1 AND action='CASH_DEPOSIT_ON_BEHALF'", bookingID).
		Scan(&auditCount); err != nil {
		t.Fatalf("counting audit rows: %v", err)
	}
	return ledgerCount, auditCount
}

// assertNoCashDepositRows fails the test if any CASH_DEPOSIT ledger row or CASH_DEPOSIT_ON_BEHALF
// audit row exists for the booking.
func assertNoCashDepositRows(t *testing.T, pool *pgxpool.Pool, bookingID uuid.UUID) {
	t.Helper()
	ledgerCount, auditCount := cashDepositRowCounts(t, pool, bookingID)
	if ledgerCount != 0 {
		t.Errorf("ledger rows for booking %s = %d, want 0", bookingID, ledgerCount)
	}
	if auditCount != 0 {
		t.Errorf("audit rows for booking %s = %d, want 0", bookingID, auditCount)
	}
}

func actorForDeposit(t *testing.T, pool *pgxpool.Pool, bookingID uuid.UUID) *uuid.UUID {
	t.Helper()
	var actor *uuid.UUID
	if err := pool.QueryRow(context.Background(),
		"SELECT actor_user_id FROM ledger_entries WHERE booking_id=$1 AND kind='CASH_DEPOSIT'", bookingID).
		Scan(&actor); err != nil {
		t.Fatalf("reading actor: %v", err)
	}
	return actor
}
