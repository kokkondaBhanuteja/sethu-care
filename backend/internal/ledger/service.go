package ledger

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/kokkondaBhanuteja/sethu-care/internal/audit"
	"github.com/kokkondaBhanuteja/sethu-care/internal/money"
	"github.com/kokkondaBhanuteja/sethu-care/internal/storage"
	"github.com/kokkondaBhanuteja/sethu-care/internal/storage/sqlcgen"
	"github.com/kokkondaBhanuteja/sethu-care/internal/topics"
)

// ErrBookingNotFound is returned when a completion names a booking that does not exist.
var ErrBookingNotFound = errors.New("ledger: booking not found")

// Service records the money side of the business (ROADMAP §6). The ledger is append-only —
// enforced by a database trigger — so this only ever INSERTs.
type Service struct {
	pool *pgxpool.Pool
}

func NewService(pool *pgxpool.Pool) *Service {
	return &Service{pool: pool}
}

// RecordCompletion writes the ledger entry for a completed booking, given how the customer
// paid. It is the booking.completed consumer, so it must be IDEMPOTENT (at-least-once
// delivery): if the booking is already billed, it does nothing.
//
//   - UPI / ONLINE -> a PENDING payment collection (a booking-specific UPI QR). REVENUE is NOT
//     booked here; it is booked by CaptureUPIPayment when the money actually lands.
//   - CASH         -> CASH_CUSTODY, attached to the booking AND the technician. They are now
//     holding company money and owe a deposit (the reconciliation screen tracks the gap).
//   - a warranty job (quoted total is zero) resolves to no entry at all — there was no payment.
func (service *Service) RecordCompletion(ctx context.Context, bookingID uuid.UUID, method PaymentMethod) error {
	if !method.Valid() {
		return fmt.Errorf("ledger: invalid payment method %q", method)
	}
	queries := sqlcgen.New(service.pool)

	booking, err := queries.GetBooking(ctx, bookingID)
	if errors.Is(err, pgx.ErrNoRows) {
		return ErrBookingNotFound
	}
	if err != nil {
		return fmt.Errorf("reading booking: %w", err)
	}

	// Warranty: nothing was charged, so there is nothing to record.
	if booking.QuotedTotalPaise.IsZero() {
		return nil
	}

	// Idempotency: already billed? (a redelivered booking.completed, or a retry).
	alreadyBilled, err := queries.CompletionLedgerExists(ctx, sqlcgen.CompletionLedgerExistsParams{
		OrderID:   &booking.OrderID,
		BookingID: &bookingID,
	})
	if err != nil {
		return fmt.Errorf("checking existing ledger entry: %w", err)
	}
	if alreadyBilled {
		return nil
	}

	// CASH lands with the technician, not the company account — record the custody debt now.
	if method == PaymentCash {
		if booking.TechnicianID == nil {
			return fmt.Errorf("ledger: cash completion for booking %s has no technician", bookingID)
		}
		methodStr := string(PaymentCash)
		customerID := booking.CustomerID
		if err := queries.InsertLedgerEntry(ctx, sqlcgen.InsertLedgerEntryParams{
			Kind:         string(EntryCashCustody),
			AmountPaise:  booking.QuotedTotalPaise,
			BookingID:    &bookingID,
			CustomerID:   &customerID,
			TechnicianID: booking.TechnicianID,
			Method:       &methodStr,
			Memo:         "cash collected on completion",
		}); err != nil {
			return fmt.Errorf("recording ledger entry: %w", err)
		}
		return nil
	}

	// UPI / ONLINE: the customer pays into the company account by scanning a booking-specific
	// UPI QR. We do NOT book REVENUE here — the money is not ours until it lands. Instead we
	// open a PENDING collection; REVENUE is booked when CaptureUPIPayment confirms it.
	_, err = queries.UpsertPendingPayment(ctx, sqlcgen.UpsertPendingPaymentParams{
		BookingID:   &bookingID,
		OrderID:     booking.OrderID,
		AmountPaise: booking.QuotedTotalPaise,
		Reference:   paymentReference(bookingID),
	})
	if err != nil {
		return fmt.Errorf("opening upi collection: %w", err)
	}
	return nil
}

// IssueFailureCredit records a goodwill CREDIT_ISSUED for a booking that FAILED — nobody could
// be found, so we owe the customer an apology credit (ROADMAP §6, §8). Attaches to the order
// (the CHECK requires it). Idempotent: a redelivered booking.failed does not double-credit.
func (service *Service) IssueFailureCredit(ctx context.Context, bookingID uuid.UUID, amount money.Money) error {
	if amount.IsZero() {
		return nil
	}
	queries := sqlcgen.New(service.pool)

	booking, err := queries.GetBooking(ctx, bookingID)
	if errors.Is(err, pgx.ErrNoRows) {
		return ErrBookingNotFound
	}
	if err != nil {
		return fmt.Errorf("reading booking: %w", err)
	}

	alreadyCredited, err := queries.CreditExistsForOrder(ctx, &booking.OrderID)
	if err != nil {
		return fmt.Errorf("checking existing credit: %w", err)
	}
	if alreadyCredited {
		return nil
	}

	orderID := booking.OrderID
	customerID := booking.CustomerID
	if err := queries.InsertLedgerEntry(ctx, sqlcgen.InsertLedgerEntryParams{
		Kind:        string(EntryCreditIssued),
		AmountPaise: amount,
		OrderID:     &orderID,
		CustomerID:  &customerID,
		Memo:        "goodwill credit — we could not find a technician",
	}); err != nil {
		return fmt.Errorf("recording credit: %w", err)
	}
	return nil
}

// Cash-reconciliation errors.
var (
	// ErrNoCustody — there is no cash held for this booking (not a cash job, or none recorded).
	ErrNoCustody = errors.New("ledger: no cash custody for this booking")
	// ErrNotYourCustody — a technician may only deposit cash they are holding (403).
	ErrNotYourCustody = errors.New("ledger: this cash is not held by you")
	// ErrAlreadyDeposited — the cash for this booking was already handed in (409).
	ErrAlreadyDeposited = errors.New("ledger: cash for this booking has already been deposited")
)

// CashPosition is one technician's cash standing: what they collected, deposited, and still owe.
type CashPosition struct {
	TechnicianID       uuid.UUID
	Name               string
	CollectedPaise     money.Money
	DepositedPaise     money.Money
	OutstandingPaise   money.Money
	OldestCollectionAt *time.Time
}

// DepositOnBehalf records a cash deposit an ADMIN accepted at the office counter, on behalf of
// the technician who was holding it. adminID is the operator who accepted the envelope — it is
// recorded as the ledger row's actor AND written to the audit trail in the same transaction as
// the deposit, mirroring RecordAdminCredit: the money row and its accountability record commit
// together or not at all.
//
// It resolves the technician from the CUSTODY record rather than taking one from the caller. That is
// the whole point: an admin handed an envelope should not also have to say whose cash it was, and
// letting them name a technician would let a mistyped id credit the wrong person's outstanding
// balance — the exact figure the reconciliation view exists to keep honest.
//
// Everything else — the no-custody, already-deposited and amount rules — is recordDeposit's, unchanged.
// This is a different DOOR to the same action, not a second version of it.
func (service *Service) DepositOnBehalf(ctx context.Context, bookingID, adminID uuid.UUID) error {
	custody, err := sqlcgen.New(service.pool).GetBookingCashCustody(ctx, &bookingID)
	if errors.Is(err, pgx.ErrNoRows) {
		return ErrNoCustody
	}
	if err != nil {
		return fmt.Errorf("reading custody: %w", err)
	}
	if custody.TechnicianID == nil {
		// Cash is outstanding but nobody is on the hook for it. Refuse rather than invent a holder.
		return ErrNoCustody
	}
	return service.recordDeposit(ctx, bookingID, *custody.TechnicianID, adminID, &adminID)
}

// RecordDeposit records that a technician handed in the cash they were holding for a booking —
// a CASH_DEPOSIT that offsets the CASH_CUSTODY, closing the loop the reconciliation view tracks.
// actorUserID is who the ledger row names as having performed the deposit; for a self-deposit the
// caller passes their own id — nobody else is party to it, so there is no separate accountability
// trail to write.
func (service *Service) RecordDeposit(ctx context.Context, bookingID, technicianID, actorUserID uuid.UUID) error {
	return service.recordDeposit(ctx, bookingID, technicianID, actorUserID, nil)
}

// recordDeposit is the shared core RecordDeposit and DepositOnBehalf both call: the no-custody,
// already-deposited and amount rules live here exactly once. actorUserID is who the ledger row
// names as having performed the deposit (the technician themselves, or the admin who accepted it
// on their behalf). auditActorID, only set for DepositOnBehalf, additionally writes an audit_logs
// entry naming the admin — the accountability record the technician-self-deposit path does not
// need. The ledger insert and the audit insert happen inside ONE transaction: if the audit write
// fails, the deposit must not be left standing either.
func (service *Service) recordDeposit(ctx context.Context, bookingID, technicianID, actorUserID uuid.UUID, auditActorID *uuid.UUID) error {
	queries := sqlcgen.New(service.pool)

	custody, err := queries.GetBookingCashCustody(ctx, &bookingID)
	if errors.Is(err, pgx.ErrNoRows) {
		return ErrNoCustody
	}
	if err != nil {
		return fmt.Errorf("reading custody: %w", err)
	}
	if custody.TechnicianID == nil || *custody.TechnicianID != technicianID {
		return ErrNotYourCustody
	}

	deposited, err := queries.DepositExistsForBooking(ctx, &bookingID)
	if err != nil {
		return fmt.Errorf("checking deposit: %w", err)
	}
	if deposited {
		return ErrAlreadyDeposited
	}

	return storage.InTx(ctx, service.pool, func(tx pgx.Tx) error {
		inTx := sqlcgen.New(tx)
		method := string(PaymentCash)
		actor := actorUserID
		if err := inTx.InsertLedgerEntry(ctx, sqlcgen.InsertLedgerEntryParams{
			Kind:         string(EntryCashDeposit),
			AmountPaise:  custody.AmountPaise,
			BookingID:    &bookingID,
			TechnicianID: &technicianID,
			Method:       &method,
			Memo:         "cash deposited",
			ActorUserID:  &actor,
		}); err != nil {
			return fmt.Errorf("recording deposit: %w", err)
		}

		if auditActorID != nil {
			admin := *auditActorID
			if err := audit.Record(ctx, tx, audit.Entry{
				ActorUserID: &admin,
				Action:      "CASH_DEPOSIT_ON_BEHALF",
				EntityType:  "booking",
				EntityID:    bookingID,
				After: map[string]string{
					"technician_id": technicianID.String(),
					"amount_paise":  custody.AmountPaise.String(),
				},
			}); err != nil {
				return fmt.Errorf("writing audit trail: %w", err)
			}
		}
		return nil
	})
}

// Reconciliation returns every technician who still owes a cash deposit, oldest first.
func (service *Service) Reconciliation(ctx context.Context) ([]CashPosition, error) {
	rows, err := sqlcgen.New(service.pool).ListCashReconciliation(ctx)
	if err != nil {
		return nil, fmt.Errorf("reading reconciliation: %w", err)
	}
	positions := make([]CashPosition, len(rows))
	for index, row := range rows {
		var technicianID uuid.UUID
		if row.TechnicianID != nil {
			technicianID = *row.TechnicianID
		}
		positions[index] = CashPosition{
			TechnicianID:       technicianID,
			Name:               row.Name,
			CollectedPaise:     row.CollectedPaise,
			DepositedPaise:     row.DepositedPaise,
			OutstandingPaise:   row.OutstandingPaise,
			OldestCollectionAt: timePointer(row.OldestCollectionAt),
		}
	}
	return positions, nil
}

// PositionForTechnician returns one technician's own cash standing (for the provider app's
// cash-held summary). A technician who has never collected cash has no ledger rows, which reads as
// an all-zero position rather than an error.
func (service *Service) PositionForTechnician(ctx context.Context, technicianID uuid.UUID) (CashPosition, error) {
	row, err := sqlcgen.New(service.pool).GetTechnicianCashPosition(ctx, &technicianID)
	if errors.Is(err, pgx.ErrNoRows) {
		return CashPosition{TechnicianID: technicianID}, nil
	}
	if err != nil {
		return CashPosition{}, fmt.Errorf("reading cash position: %w", err)
	}
	return CashPosition{
		TechnicianID:     technicianID,
		CollectedPaise:   row.CollectedPaise,
		DepositedPaise:   row.DepositedPaise,
		OutstandingPaise: row.OutstandingPaise,
	}, nil
}

// CashDeposit is one clearing: money that left the technician's custody, when, and who received
// it. ReceivedByName is empty in TWO cases, both enforced in the query (ListTechnicianDeposits),
// not by the caller comparing names: (1) actor_user_id is NULL — a deposit recorded before the
// actor column existed, or (should it ever happen) a row nothing wrote an actor for; never
// substitute "system" or "admin" for it. (2) actor_user_id equals the depositing technician's own
// id — a self-deposit. A technician handing cash to themselves is not a third party confirming
// receipt, so naming them here would assert an accountability check that never happened. Do not
// "restore" the name for case (2): that is the exact bug this comment exists to prevent.
type CashDeposit struct {
	BookingID      uuid.UUID
	AmountPaise    money.Money
	DepositedAt    time.Time
	ReceivedByName string
}

// depositHistoryLimit caps the technician's clearing log. Ten covers "did this morning's handover
// land" — the question the screen exists to answer — without turning a phone screen into a ledger.
const depositHistoryLimit = 10

// DepositHistoryForTechnician lists recent clearings so an outstanding balance is auditable rather
// than merely asserted.
func (service *Service) DepositHistoryForTechnician(ctx context.Context, technicianID uuid.UUID) ([]CashDeposit, error) {
	queries := sqlcgen.New(service.pool)
	rows, err := queries.ListTechnicianDeposits(ctx, sqlcgen.ListTechnicianDepositsParams{
		TechnicianID: &technicianID,
		RowLimit:     depositHistoryLimit,
	})
	if err != nil {
		return nil, fmt.Errorf("reading deposit history: %w", err)
	}
	deposits := make([]CashDeposit, len(rows))
	for index, row := range rows {
		var bookingID uuid.UUID
		if row.BookingID != nil {
			bookingID = *row.BookingID
		}
		deposits[index] = CashDeposit{
			BookingID:      bookingID,
			AmountPaise:    row.AmountPaise,
			DepositedAt:    row.CreatedAt.Time,
			ReceivedByName: row.ReceivedByName,
		}
	}
	return deposits, nil
}

func timePointer(timestamp pgtype.Timestamptz) *time.Time {
	if !timestamp.Valid {
		return nil
	}
	return &timestamp.Time
}

// ErrPaymentNotFound is returned when a capture or read names a collection that does not exist.
var ErrPaymentNotFound = errors.New("ledger: payment not found")

// Collection is a UPI payment we are collecting for a booking: the amount, our reference (the
// UPI `tr`), and where it stands. CustomerID and TechnicianID ride along so a read can be
// authorized to the owning customer or the assigned technician.
type Collection struct {
	Reference      string
	Amount         money.Money
	Status         PaymentStatus
	BookingID      uuid.UUID
	OrderID        uuid.UUID
	CustomerID     uuid.UUID
	TechnicianID   *uuid.UUID
	PaymentLinkURL string
}

// PendingPayment is a UPI collection still awaiting capture, for the ops payments queue.
// BookingID is nil for a product order's collection (00032_product_orders.sql) — OrderID is
// always present either way, so a caller can tell a product order's pending collection apart
// from a service order's without a second lookup.
type PendingPayment struct {
	Reference   string
	BookingID   *uuid.UUID
	OrderID     uuid.UUID
	AmountPaise money.Money
	Status      PaymentStatus
	CreatedAt   time.Time
}

// PendingPayments lists every collection still PENDING, oldest first — what the admin console shows
// as the payments queue. In production the PSP webhook captures these instead.
func (service *Service) PendingPayments(ctx context.Context) ([]PendingPayment, error) {
	rows, err := sqlcgen.New(service.pool).ListPendingPayments(ctx)
	if err != nil {
		return nil, fmt.Errorf("listing pending payments: %w", err)
	}
	payments := make([]PendingPayment, len(rows))
	for index, row := range rows {
		payments[index] = PendingPayment{
			Reference:   row.Reference,
			BookingID:   row.BookingID,
			OrderID:     row.OrderID,
			AmountPaise: row.AmountPaise,
			Status:      PaymentStatus(row.Status),
			CreatedAt:   row.CreatedAt.Time,
		}
	}
	return payments, nil
}

// CollectionForBooking returns the UPI collection opened for a booking, for the customer (or the
// assigned technician) to render the QR. ErrPaymentNotFound if the booking has no collection —
// it was cash, a warranty job, or is not yet completed.
func (service *Service) CollectionForBooking(ctx context.Context, bookingID uuid.UUID) (Collection, error) {
	row, err := sqlcgen.New(service.pool).GetPaymentByBooking(ctx, &bookingID)
	if errors.Is(err, pgx.ErrNoRows) {
		return Collection{}, ErrPaymentNotFound
	}
	if err != nil {
		return Collection{}, fmt.Errorf("reading collection: %w", err)
	}
	// This query only ever matches a row with a real booking_id (it INNER JOINs bookings on it),
	// so row.BookingID is never nil here — Collection.BookingID stays the plain uuid.UUID every
	// existing caller (payments.go's booking-collection handler) already expects.
	collectionBookingID := bookingID
	if row.BookingID != nil {
		collectionBookingID = *row.BookingID
	}
	return Collection{
		Reference:      row.Reference,
		Amount:         row.AmountPaise,
		Status:         PaymentStatus(row.Status),
		BookingID:      collectionBookingID,
		OrderID:        row.OrderID,
		CustomerID:     row.CustomerID,
		TechnicianID:   row.TechnicianID,
		PaymentLinkURL: row.PaymentLinkUrl,
	}, nil
}

// SetPaymentLink persists the provider's hosted payment-link URL for a collection, so the same link
// is reused on every fetch instead of a new one being created each time.
func (service *Service) SetPaymentLink(ctx context.Context, reference, url string) error {
	if err := sqlcgen.New(service.pool).SetPaymentLink(ctx, sqlcgen.SetPaymentLinkParams{
		Reference:      reference,
		PaymentLinkUrl: url,
	}); err != nil {
		return fmt.Errorf("saving payment link: %w", err)
	}
	return nil
}

// CaptureUPIPayment records that the customer's UPI payment landed in the company account. It
// is the money-moved moment: it marks the collection CAPTURED and books REVENUE against the
// order, atomically. In production the caller is the PSP webhook; in P1 an admin confirms it.
//
// Idempotent: a redelivered/duplicate capture (already CAPTURED, or REVENUE already booked)
// records nothing further.
func (service *Service) CaptureUPIPayment(ctx context.Context, reference string, providerRef *string) error {
	queries := sqlcgen.New(service.pool)

	payment, err := queries.GetPaymentByReference(ctx, reference)
	if errors.Is(err, pgx.ErrNoRows) {
		return ErrPaymentNotFound
	}
	if err != nil {
		return fmt.Errorf("reading payment: %w", err)
	}
	if payment.Status == string(PaymentCaptured) {
		return nil // already captured
	}

	// The paying customer's id, for the REVENUE row below. A service order's collection still
	// carries its booking (unchanged from before this package knew about product orders); a
	// product order's collection has BookingID nil (00032_product_orders.sql) and the customer
	// comes straight from the order instead — orders.customer_id has carried it since 00006.
	var customerID uuid.UUID
	if payment.BookingID != nil {
		booking, err := queries.GetBooking(ctx, *payment.BookingID)
		if err != nil {
			return fmt.Errorf("reading booking for capture: %w", err)
		}
		customerID = booking.CustomerID
	} else {
		customerID, err = queries.GetOrderCustomer(ctx, payment.OrderID)
		if err != nil {
			return fmt.Errorf("reading order for capture: %w", err)
		}
	}

	// Mark captured, book REVENUE, and mark the order PAID together — the money-moved record and
	// the ledger cannot disagree.
	return storage.InTx(ctx, service.pool, func(tx pgx.Tx) error {
		inTx := queries.WithTx(tx)

		// Guard against double-booking REVENUE if two captures race past the status check.
		alreadyBooked, err := inTx.CompletionLedgerExists(ctx, sqlcgen.CompletionLedgerExistsParams{
			OrderID:   &payment.OrderID,
			BookingID: payment.BookingID,
		})
		if err != nil {
			return fmt.Errorf("checking existing revenue: %w", err)
		}
		if !alreadyBooked {
			// A SAVEPOINT, not the outer tx directly: ledger_entries_one_revenue_per_order_idx
			// (00033_ledger_revenue_unique.sql) can refuse THIS insert under a genuine concurrent
			// capture — but Postgres aborts the WHOLE transaction on any failed statement, not just
			// the one that failed. Without a savepoint to roll back to, MarkPaymentCaptured/
			// MarkOrderPaid below would then fail too, with an unrelated "current transaction is
			// aborted" error, even though the concurrent conflict itself is entirely expected and
			// already handled. Caught this the hard way: an early version without the savepoint
			// passed a low-concurrency version of TestCaptureUPIPaymentIsSafeUnderConcurrentDelivery
			// by accident (the race never actually fired at 8 goroutines) and only failed once that
			// test was strengthened to 40, with exactly this "transaction is aborted" error.
			savepoint, spErr := tx.Begin(ctx)
			if spErr != nil {
				return fmt.Errorf("opening revenue savepoint: %w", spErr)
			}
			methodStr := string(PaymentUPI)
			insertErr := sqlcgen.New(savepoint).InsertLedgerEntry(ctx, sqlcgen.InsertLedgerEntryParams{
				Kind:        string(EntryRevenue),
				AmountPaise: payment.AmountPaise,
				OrderID:     &payment.OrderID,
				CustomerID:  &customerID,
				Method:      &methodStr,
				Memo:        "upi payment captured",
			})
			if insertErr != nil {
				if rollbackErr := savepoint.Rollback(ctx); rollbackErr != nil {
					return fmt.Errorf("rolling back revenue savepoint: %w", rollbackErr)
				}
				// CompletionLedgerExists is check-then-insert: two GENUINELY CONCURRENT captures of
				// the same reference (a webhook and the replay sweep, say) can both pass that check
				// before either commits. The unique index is the structural backstop — the loser's
				// INSERT fails here with a unique violation, not a lost update. That is the WINNER
				// having already booked the money, so this call has nothing left to do for the
				// ledger and falls through to mark ITS OWN payment/order rows, same as the
				// alreadyBooked branch.
				if !storage.IsSQLState(insertErr, "23505") {
					return fmt.Errorf("recording revenue: %w", insertErr)
				}
			} else if commitErr := savepoint.Commit(ctx); commitErr != nil {
				return fmt.Errorf("committing revenue savepoint: %w", commitErr)
			}
		}

		if err := inTx.MarkPaymentCaptured(ctx, sqlcgen.MarkPaymentCapturedParams{
			Reference:   reference,
			ProviderRef: providerRef,
		}); err != nil {
			return fmt.Errorf("marking captured: %w", err)
		}

		// The first writer orders.status has ever had (see db/queries/orders.sql's
		// MarkOrderPaid doc) — idempotent, so a redelivered capture leaves an already-PAID
		// order untouched, for a product order and a completed-and-paid service order alike.
		if err := inTx.MarkOrderPaid(ctx, payment.OrderID); err != nil {
			return fmt.Errorf("marking order paid: %w", err)
		}

		// SLICE C3's TRIGGER. payment.BookingID == nil is this function's existing signal for "a
		// product order's collection" (see the customer-id lookup above) — the same signal, reused,
		// rather than importing internal/order for a Kind this package has no other reason to know.
		// order.paid rides the SAME transactional outbox every other domain event uses: inserted
		// here, atomically with the capture and MarkOrderPaid above, so a crash between "payment
		// captured" and "fulfilment notified" cannot lose the event. internal/app's consumer claims
		// the order's units (internal/catalog.ClaimUnits) or, if stock ran out between checkout and
		// payment, records the out-of-stock refund (RecordOutOfStockRefund below) — deliberately
		// NOT done here: ledger must not import catalog/order to decide how a product gets
		// fulfilled, the same reasoning that keeps booking's own event consumers out of booking.
		//
		// Emitted on every payment.BookingID == nil capture that reaches this far — including a
		// SERVICE order? No: a service order's payment always carries a booking (payments.
		// booking_id NOT NULL for those rows, 00032's partial-unique-index doc), so this branch is
		// reached only for a product order. A genuinely concurrent capture race (the savepoint
		// branch above) CAN reach here twice for the same order, and DOES write two order.paid rows
		// — this function does not (and cannot, without serialising every capture on the order)
		// prevent that. What stops it double-claiming is downstream, not here: two order.paid
		// deliveries for the same order — even processed by two separate outbox worker instances,
		// genuinely concurrently — are made safe by catalog.ClaimUnits' own
		// `SELECT ... FOR UPDATE` on the order row (C3 review IMPORTANT 1; see that function's own
		// doc), not by ClaimUnits' AlreadyClaimed check alone, which is check-then-act and cannot
		// close this race by itself.
		if payment.BookingID == nil {
			orderPaidPayload, err := json.Marshal(orderPaidEvent{OrderID: payment.OrderID, CustomerID: customerID})
			if err != nil {
				return fmt.Errorf("marshalling order.paid: %w", err)
			}
			if err := inTx.InsertOutboxEvent(ctx, sqlcgen.InsertOutboxEventParams{
				AggregateType: "order", AggregateID: payment.OrderID,
				EventType: topics.OrderPaid.String(), Payload: orderPaidPayload,
			}); err != nil {
				return fmt.Errorf("writing order.paid: %w", err)
			}
		}
		return nil
	})
}

// orderPaidEvent is order.paid's payload.
type orderPaidEvent struct {
	OrderID    uuid.UUID `json:"order_id"`
	CustomerID uuid.UUID `json:"customer_id"`
}

// RecordOutOfStockRefund is slice C3's stock-ran-out path: internal/catalog.ClaimUnits returned
// ErrOutOfStock because fewer units survived to payment capture than the customer paid for (the
// checkout/payment race internal/order's ErrInsufficientStock doc describes). The customer paid
// for an appliance that no longer exists, and silently keeping their money is the worst possible
// outcome — so this puts the order in a state ops can see and must act on, with the money
// accounted for, never silently swallowed.
//
// THIS IS NOT AN AUTOMATED RAZORPAY REFUND. internal/razorpay exposes exactly two operations —
// CreatePaymentLink and VerifyWebhook — and no refund call (see that package's own CLAUDE.md); a
// real refund needs a NEW Razorpay API integration this slice does not build. What this method
// does: records a CREDIT_ISSUED ledger entry (the money is accounted for, on the books) and
// flips orders.status to REFUNDED (ops's queue can filter on it) — mirroring
// IssueFailureCredit's shape exactly, minus the booking. A HUMAN STILL HAS TO ACTUALLY MOVE THE
// MONEY: process the refund from the Razorpay dashboard against this order's payment reference
// (ProductPaymentForOrder's Reference) and confirm the credit against it. This method does not
// and cannot do that part.
//
// Idempotent: CreditExistsForOrder is the same guard IssueFailureCredit uses, reused verbatim —
// a redelivered order.paid event that hits ErrOutOfStock twice records the credit once.
//
// C3 review minor, recorded rather than fixed: that guard runs BEFORE the transaction opens
// below, so it is check-then-act, the same shape IssueFailureCredit already accepted (there is no
// unique index on ledger_entries for CREDIT_ISSUED the way ledger_entries_one_revenue_per_order_idx
// backs REVENUE). Two GENUINELY CONCURRENT calls for the same order — e.g. two order.paid
// redeliveries both hitting ErrOutOfStock at once, the exact scenario catalog.ClaimUnits' own
// LockOrderForClaim now closes for the CLAIM — could in principle both pass this check and both
// insert a credit. Not fixed here because it would need the same order-row lock ClaimUnits takes,
// which this function does not currently share a transaction with; left as an accepted,
// pre-existing risk this slice inherits rather than introduces.
func (service *Service) RecordOutOfStockRefund(ctx context.Context, orderID, customerID uuid.UUID, amount money.Money) error {
	if amount.IsZero() {
		return nil
	}
	queries := sqlcgen.New(service.pool)

	alreadyCredited, err := queries.CreditExistsForOrder(ctx, &orderID)
	if err != nil {
		return fmt.Errorf("checking existing credit: %w", err)
	}
	if alreadyCredited {
		return nil
	}

	return storage.InTx(ctx, service.pool, func(tx pgx.Tx) error {
		inTx := queries.WithTx(tx)
		if err := inTx.InsertLedgerEntry(ctx, sqlcgen.InsertLedgerEntryParams{
			Kind:        string(EntryCreditIssued),
			AmountPaise: amount,
			OrderID:     &orderID,
			CustomerID:  &customerID,
			Memo:        "stock ran out after payment — refund owed; a human must process it via the Razorpay dashboard",
		}); err != nil {
			return fmt.Errorf("recording out-of-stock credit: %w", err)
		}
		// Guarded to PAID -> REFUNDED only (see MarkOrderRefunded's own doc): a redelivered event
		// that races this transaction sees status already REFUNDED and this is a no-op, exactly
		// like MarkOrderPaid's own idempotency.
		if err := inTx.MarkOrderRefunded(ctx, orderID); err != nil {
			return fmt.Errorf("marking order refunded: %w", err)
		}
		return nil
	})
}

// paymentReference derives the UPI transaction reference from the booking id — deterministic, so
// opening a collection is idempotent, and unique, so a capture maps to exactly one booking. It
// fits inside the UPI `tr` length limit (2 + 32 hex = 34 chars).
func paymentReference(bookingID uuid.UUID) string {
	return "SC" + strings.ReplaceAll(bookingID.String(), "-", "")
}

// orderPaymentReference is paymentReference's product-order counterpart — same shape, same
// length, a different prefix only so a reference in a log line reads as which kind of purchase
// it is. Idempotency and uniqueness reason identically: deterministic from the order id.
func orderPaymentReference(orderID uuid.UUID) string {
	return "SP" + strings.ReplaceAll(orderID.String(), "-", "")
}

// ProductPayment is a UPI collection for a PRODUCT order — Collection's counterpart for a
// purchase with no booking and no assigned technician to authorize a second party against.
type ProductPayment struct {
	Reference      string
	Amount         money.Money
	Status         PaymentStatus
	OrderID        uuid.UUID
	CustomerID     uuid.UUID
	PaymentLinkURL string
}

// OpenProductOrderPayment opens (or returns the existing) UPI collection for a product order —
// slice C2's checkout, the product-order counterpart of RecordCompletion's UPI branch. Idempotent
// under payments_order_id_unique_idx: a checkout retry for the same order returns the same
// collection rather than opening a second one.
func (service *Service) OpenProductOrderPayment(ctx context.Context, orderID uuid.UUID, amount money.Money, customerID uuid.UUID) (ProductPayment, error) {
	row, err := sqlcgen.New(service.pool).UpsertOrderPayment(ctx, sqlcgen.UpsertOrderPaymentParams{
		OrderID:     orderID,
		AmountPaise: amount,
		Reference:   orderPaymentReference(orderID),
	})
	if err != nil {
		return ProductPayment{}, fmt.Errorf("opening product order payment: %w", err)
	}
	return ProductPayment{
		Reference: row.Reference, Amount: row.AmountPaise, Status: PaymentStatus(row.Status),
		OrderID: orderID, CustomerID: customerID,
	}, nil
}

// ProductPaymentForOrder returns the collection opened for a product order, for its owning
// customer to fetch the payment link/status. ErrPaymentNotFound if no collection was ever opened
// for it (or the order names a service order instead — GetPaymentByOrder only ever matches a
// booking-less collection).
func (service *Service) ProductPaymentForOrder(ctx context.Context, orderID uuid.UUID) (ProductPayment, error) {
	row, err := sqlcgen.New(service.pool).GetPaymentByOrder(ctx, orderID)
	if errors.Is(err, pgx.ErrNoRows) {
		return ProductPayment{}, ErrPaymentNotFound
	}
	if err != nil {
		return ProductPayment{}, fmt.Errorf("reading product order payment: %w", err)
	}
	return ProductPayment{
		Reference: row.Reference, Amount: row.AmountPaise, Status: PaymentStatus(row.Status),
		OrderID: row.OrderID, CustomerID: row.CustomerID, PaymentLinkURL: row.PaymentLinkUrl,
	}, nil
}
