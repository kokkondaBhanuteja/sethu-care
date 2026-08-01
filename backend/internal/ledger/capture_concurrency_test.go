package ledger_test

import (
	"context"
	"sync"
	"testing"

	"github.com/kokkondaBhanuteja/sethu-care/internal/ledger"
	"github.com/kokkondaBhanuteja/sethu-care/internal/storage/storagetest"
)

// C2 review, IMPORTANT 2: CompletionLedgerExists (the guard inside CaptureUPIPayment) is
// check-then-insert. A SEQUENTIAL redelivery — the case the gateway inbox dedupe and checkout's
// Idempotency-Key both already stop before it even reaches here — always sees the earlier row and
// never races. Two GENUINELY CONCURRENT captures of the same reference (a webhook and the parked-
// event replay sweep confirming at the same instant, say) can both pass the check before either
// commits, and both attempt to book REVENUE — a double credit, and real money.
// ledger_entries_one_revenue_per_order_idx (00033_ledger_revenue_unique.sql) is the structural
// backstop; CaptureUPIPayment catches the resulting unique-violation SQLSTATE and treats it as
// "someone else already booked this money" rather than surfacing a raw DB error.
//
// This exercises a SERVICE order's booking payment specifically, not a product order's — but
// CaptureUPIPayment is the ONE function serving both (see its own doc comment on resolving the
// customer id from the booking or the order), so there is no shape difference at the point where
// the race actually happens. Proving it here proves it identically for a product order's checkout
// payment.
//
// FAILS AGAINST THE UNFIXED CODE TWO WAYS: (a) without 00033's index, this can — nondeterministically,
// racily — leave more than one REVENUE row for the order; (b) with the index added but without
// CaptureUPIPayment's storage.IsSQLState(err, "23505") tolerance, every losing goroutine returns a
// raw unique-violation error instead of resolving idempotently, which the error-count assertion
// below also catches.
func TestCaptureUPIPaymentIsSafeUnderConcurrentDelivery(t *testing.T) {
	pool := storagetest.NewPool(t, migrationsDir)
	ctx := context.Background()
	ledgerService := ledger.NewService(pool)

	bookingID, orderID, _ := seedCompletedBooking(t, pool, "599")
	if err := ledgerService.RecordCompletion(ctx, bookingID, ledger.PaymentUPI); err != nil {
		t.Fatalf("RecordCompletion: %v", err)
	}
	collection, err := ledgerService.CollectionForBooking(ctx, bookingID)
	if err != nil {
		t.Fatalf("CollectionForBooking: %v", err)
	}

	const concurrentDeliveries = 40
	captureErrors := make([]error, concurrentDeliveries)

	// A starting gate: every goroutine blocks on startingLine.Wait() until the main goroutine
	// releases them together with startingLine.Done(), so the captures genuinely overlap instead
	// of running one after another in launch order.
	var startingLine sync.WaitGroup
	startingLine.Add(1)
	var deliveries sync.WaitGroup
	for index := range captureErrors {
		deliveries.Add(1)
		go func(index int) {
			defer deliveries.Done()
			startingLine.Wait()
			captureErrors[index] = ledgerService.CaptureUPIPayment(ctx, collection.Reference, nil)
		}(index)
	}
	startingLine.Done()
	deliveries.Wait()

	for index, captureErr := range captureErrors {
		if captureErr != nil {
			t.Errorf("concurrent capture %d returned an error instead of resolving idempotently: %v", index, captureErr)
		}
	}

	_, _, count := revenueForOrder(t, pool, orderID)
	if count != 1 {
		t.Fatalf("REVENUE rows after %d concurrent deliveries = %d, want exactly 1", concurrentDeliveries, count)
	}
}
