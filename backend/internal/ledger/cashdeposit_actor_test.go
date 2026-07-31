package ledger_test

import (
	"context"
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

// The ledger row and its audit entry must commit or roll back together. DepositOnBehalf's own
// signature cannot be used to induce "audit fails, ledger already succeeded" cleanly: it
// deliberately threads ONE admin id into both writes (that is the whole point — one
// accountable actor, not two), so a bad id fails whichever of the two statements runs first,
// not specifically the audit half.
//
// Instead this drives the exact two queries DepositOnBehalf composes — InsertLedgerEntry then
// audit.Record — through the same storage.InTx wrapper it uses, giving the ledger write a real
// admin id (so it succeeds) and the audit write a bogus one (so its actor_user_id FK fails
// after the ledger row is already staged in the transaction). That reproduces "ledger succeeded,
// then audit failed" precisely, and proves the rollback undoes both.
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
