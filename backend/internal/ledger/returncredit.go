package ledger

// Slice C4's money leg (docs/superpowers/specs/2026-08-03-appliance-returns-design.md, §5).
//
// WHY THIS IS A PACKAGE-LEVEL FUNCTION TAKING A TX, and not a *Service method like every other
// write in this package. internal/returns' collect step has to stamp product_units.returned_at,
// write this credit and mark the order REFUNDED in ONE transaction — if the credit lands and the
// stamp does not, the customer has been refunded for an appliance the system still believes they
// own, and the ledger's append-only trigger means that row can only ever be offset, never undone.
// A *Service method opening its own storage.InTx (RecordAdminCredit's shape) cannot join a caller's
// transaction, so this mirrors audit.Record instead: the money row commits with the change it
// describes, or neither exists.
//
// Money stays OWNED by this package all the same — internal/returns never touches ledger_entries
// itself, it calls this. That is the same boundary audit.Record keeps for audit_logs.

import (
	"context"
	"fmt"

	"github.com/google/uuid"

	"github.com/kokkondaBhanuteja/sethu-care/internal/money"
	"github.com/kokkondaBhanuteja/sethu-care/internal/storage/sqlcgen"
)

// ReturnCredit is one CREDIT_ISSUED owed because an appliance came back.
type ReturnCredit struct {
	// ReturnID is what the credit is KEYED to, and the whole point of this type existing.
	// ledger_entries_one_credit_per_return_idx (00039_appliance_returns.sql) makes at most one
	// CREDIT_ISSUED per return structural — the grain CreditExistsForOrder cannot reach, since
	// that guard is order-wide and an order can legitimately already carry a goodwill credit
	// (IssueFailureCredit) or an out-of-stock credit (RecordOutOfStockRefund).
	ReturnID   uuid.UUID
	OrderID    uuid.UUID
	CustomerID uuid.UUID
	// Amount is the full order total. Full refunds only (design §6): no proration, no restocking
	// fee, and no deduction for the delivery-and-install visit — C3 books that visit at ZERO, so
	// deducting for it would invent a charge the customer was never shown at checkout.
	Amount money.Money
	Memo   string
}

// RecordReturnCredit writes the return's CREDIT_ISSUED row using the CALLER'S transaction.
//
// THIS IS NOT AN AUTOMATED RAZORPAY REFUND, exactly as RecordOutOfStockRefund is not:
// internal/razorpay has no refund call and razorpay_webhook.go consumes `payment_link.paid` only,
// so there is no refund webhook to confirm anything against. This records that the money is OWED
// and puts it on the books; an operator still performs the actual refund from the Razorpay
// dashboard and closes the return with its provider reference
// (internal/returns.Service.RecordManualRefund).
//
// NO SAVEPOINT, deliberately — the contrast with CaptureUPIPayment's REVENUE insert is the point.
// There, two genuinely concurrent captures can both pass a check-then-act guard, so a unique
// violation is an EXPECTED outcome that must be caught and tolerated, which needs a savepoint
// because Postgres aborts the whole transaction on any failed statement. Here the caller holds
// `SELECT ... FOR UPDATE` on the order row AND on the return row before it ever gets this far, so
// a second collect for the same return is already blocked and has already been refused on status.
// A unique violation reaching this insert would therefore mean a genuine bug, and aborting the
// transaction — refusing to stamp returned_at or mark the order REFUNDED either — is the correct
// response to it, not something to swallow.
func RecordReturnCredit(ctx context.Context, tx sqlcgen.DBTX, credit ReturnCredit) error {
	if credit.Amount.Paise() <= 0 {
		return fmt.Errorf("ledger: a return credit must be a positive amount, got %s", credit.Amount)
	}
	returnID := credit.ReturnID
	orderID := credit.OrderID
	customerID := credit.CustomerID
	if _, err := sqlcgen.New(tx).InsertReturnCredit(ctx, sqlcgen.InsertReturnCreditParams{
		AmountPaise: credit.Amount,
		OrderID:     &orderID,
		CustomerID:  &customerID,
		ReturnID:    &returnID,
		Memo:        credit.Memo,
	}); err != nil {
		return fmt.Errorf("recording return credit: %w", err)
	}
	return nil
}
