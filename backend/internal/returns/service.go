// Package returns owns the appliance store's RETURN — slice C4
// (docs/superpowers/specs/2026-08-03-appliance-returns-design.md).
//
// IT IS A CONSUMER, NEVER A CORE. It reaches internal/ledger (the return credit),
// internal/audit (who decided what), internal/order (is this order still PAID) and, in later
// slices, booking/alert/notifications — so it can never sit on the inward side of depguard's
// `cores-must-not-import-consumers` rule. Nothing in internal/{order,catalog,booking,identity,
// auth,address,push} may import it back.
//
// OPS-ONLY. There is no customer return request and no customer-facing state here (design §1):
// ROADMAP.md:584 already ruled "no returns automation — ops handles returns by hand until volume
// proves it hurts", and internal/httpapi registers exactly two customer order operations
// (checkout, getOrder) with no purchase history to start a request from. It is also the wrong
// conversation to automate: SETHU manufactures and services these appliances, so "it isn't
// draining" is a service visit rather than an RMA, and a form cannot tell those apart. The
// customer's visibility comes from notifications plus orders.status = REFUNDED on the order they
// can already fetch — both later slices.
//
// A RETURNED UNIT DOES NOT GO BACK ON THE SHELF. See 00039_appliance_returns.sql's header for the
// outage that the older spec's "released back to stock" sentence would have caused, and design §2
// for the accepted cost of the direction taken instead.
package returns

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/kokkondaBhanuteja/sethu-care/internal/audit"
	"github.com/kokkondaBhanuteja/sethu-care/internal/ledger"
	"github.com/kokkondaBhanuteja/sethu-care/internal/money"
	"github.com/kokkondaBhanuteja/sethu-care/internal/order"
	"github.com/kokkondaBhanuteja/sethu-care/internal/storage"
	"github.com/kokkondaBhanuteja/sethu-care/internal/storage/sqlcgen"
)

var (
	// ErrReturnNotFound — no such return (→ 404).
	ErrReturnNotFound = errors.New("returns: return not found")
	// ErrOrderNotFound — no such order (→ 404).
	ErrOrderNotFound = errors.New("returns: order not found")
	// ErrNotAProductOrder — a SERVICE order has no appliance to hand back. A dissatisfied
	// service customer is a refund on the booking (internal/rescue's refund screen), not a return.
	ErrNotAProductOrder = errors.New("returns: only a product order can be returned")
	// ErrOrderNotPaid — the order is not PAID, so there is nothing to refund. Checked at BOTH
	// Open and Approve, and the second check is not redundant: an order can leave PAID between
	// the two (internal/ledger.RecordOutOfStockRefund flips PAID → REFUNDED when the claim finds
	// stock gone), and approving a return on an order that has already been refunded once would
	// credit the customer twice for one purchase.
	ErrOrderNotPaid = errors.New("returns: order is not in a refundable state")
	// ErrReturnAlreadyOpen — this order already has a LIVE return
	// (order_returns_one_open_per_order; → 409). Translated from the unique violation rather
	// than pre-checked in Go, so two operators opening a return at the same instant cannot both
	// succeed.
	ErrReturnAlreadyOpen = errors.New("returns: this order already has an open return")
	// ErrInvalidTransition — the return is not in a state this action can move it out of
	// (→ 409). The legal edges are listed on Status.
	ErrInvalidTransition = errors.New("returns: the return is not in a state that allows this")
	// ErrAlreadyReturned — the appliance has already come back (→ 409). Raised both by the
	// status guard and, structurally, by MarkOrderUnitsReturned stamping zero rows — see
	// Collect's own doc for why the second one is a DB predicate and not a Go check.
	ErrAlreadyReturned = errors.New("returns: this order's units have already been returned")
	// ErrRefundReferenceRequired — recording a refund without the provider's reference would be
	// asserting money moved with no evidence (order_returns_paid_refunds_carry_evidence).
	ErrRefundReferenceRequired = errors.New("returns: a refund provider reference is required")
	// ErrDuplicateProviderReference — that Razorpay refund id already closes another return
	// (order_returns_provider_refund_idx; → 409). One movement of money, one return.
	ErrDuplicateProviderReference = errors.New("returns: that refund provider reference is already recorded")
	// ErrInvalidReasonCode — the reason code is not one of AllReasonCodes().
	ErrInvalidReasonCode = errors.New("returns: unknown return reason code")
)

// Return is one appliance coming back, with the money it owes the customer.
type Return struct {
	ID           uuid.UUID
	OrderID      uuid.UUID
	Status       Status
	ReasonCode   ReasonCode
	Notes        string
	RefundAmount money.Money
	// OpenedByUserID is always an operator (returns are ops-only). DecidedByUserID is nil until
	// somebody decides, and STAYS the approving admin through the system-driven collect step —
	// see DecideOrderReturn's COALESCE.
	OpenedByUserID  uuid.UUID
	DecidedByUserID *uuid.UUID
	// PickupBookingID is nil for the whole of this slice: the collection booking is a later
	// slice's work (design §7). It deliberately never carries product_unit_id — see the column's
	// own comment in 00039.
	PickupBookingID         *uuid.UUID
	RefundProviderReference string
	RefundPaidAt            *time.Time
	CreatedAt               time.Time
	UpdatedAt               time.Time
	Version                 int32
}

// Service is the return state machine and the two transitions that move data.
type Service struct {
	pool *pgxpool.Pool
	// trail reads the idempotent-replay store Open writes into. Built here rather than injected,
	// so every caller of NewService gets the replay path automatically — it is not optional
	// behaviour that a wiring mistake should be able to leave out.
	trail *audit.Service
}

func NewService(pool *pgxpool.Pool) *Service {
	return &Service{pool: pool, trail: audit.NewService(pool)}
}

// openReplayOperation is the operation id Open's replay record is stored under, and the action
// that record carries — one string for both, the shape internal/rescue's operation ids use.
const openReplayOperation = "RETURN_OPEN"

// OpenReceipt is what a replayed Idempotency-Key finds: the id of the return the FIRST Open
// created. Deliberately only the id and not a snapshot of the row — Open re-reads the return and
// hands back its CURRENT state, so a replay can never answer with a status that has since moved
// on (a return opened and then rejected replays as the REJECTED return it now is).
type OpenReceipt struct {
	ReturnID uuid.UUID `json:"returnId"`
}

// OpenInput is an operator opening a return on a paid product order.
type OpenInput struct {
	OrderID        uuid.UUID
	ReasonCode     ReasonCode
	Notes          string
	OpenedByUserID uuid.UUID
	// IdempotencyKey is the operator-minted Idempotency-Key for this intent, and is OPTIONAL —
	// empty means "no replay record", exactly as a nil ReplayKeyID does for
	// internal/ledger.RecordAdminCredit. A caller with no key (a test, a future consumer) still
	// gets a working Open.
	//
	// The RAW key, not a derived key id: the subject a key is derived against is the ORDER (the
	// return does not exist yet to be named), so unlike internal/rescue — where the caller
	// already holds the booking id the receipt is keyed to — there is nothing the caller could
	// derive it from that this function does not already know.
	IdempotencyKey string
}

// Open records a return in REQUESTED. Nothing moves yet — no money, no stock, no booking.
//
// It takes LockOrderForClaim on the order first, like every other transaction in this file: the
// refund amount is CAPTURED here from orders.total_paise and never re-read, so it must be the
// total of an order nothing else is concurrently claiming units for or refunding.
//
// Full refunds only (design §6): orders.total_paise, in full. No proration, no restocking fee, and
// nothing deducted for the delivery-and-install visit — C3 books that visit at zero, so deducting
// for "the install we performed" would invent a charge the customer was never shown at checkout.
//
// IDEMPOTENCY-KEY REPLAY (the design's States table, `— → REQUESTED`). A repeated Open under one
// key returns the return the first one created instead of opening a second.
//
// THIS IS NOT REDUNDANT WITH order_returns_one_open_per_order. That index forbids two LIVE returns
// on one order and nothing more, so the moment a return leaves the live set the door opens again:
// an operator whose first request timed out after the return was opened AND rejected retries, the
// index has nothing to say about it, and the order ends up carrying two returns for one intent.
// The replay record is the only thing that catches that sequence, and
// TestOpenReturnReplaysOneIdempotencyKey drives exactly it.
//
// THE RECEIPT IS WRITTEN IN THE SAME TRANSACTION AS THE RETURN ROW (audit.RecordAdminActionTx —
// the discipline internal/ledger.RecordAdminCredit already follows for the refund screen's
// receipt). A receipt that commits separately from the thing it describes is worse than none: it
// either names a return that rolled back, or is missing for one that committed, and in both cases
// the replay answers confidently with the wrong thing.
//
// The LOOKUP is outside the transaction, matching internal/rescue's replayInto: lookup-then-act
// with no unique guard, so two SIMULTANEOUS requests carrying one key can both reach the insert.
// The domain's own guard is what makes the loser safe there — the second insert hits
// order_returns_one_open_per_order and comes back ErrReturnAlreadyOpen (409), never a second
// return. The case the header exists for, a retry after a timeout, is sequential and always finds
// the receipt.
func (service *Service) Open(ctx context.Context, in OpenInput) (Return, error) {
	if !in.ReasonCode.Valid() {
		return Return{}, fmt.Errorf("%w: %q", ErrInvalidReasonCode, in.ReasonCode)
	}

	var replayKeyID uuid.UUID
	if in.IdempotencyKey != "" {
		replayKeyID = audit.ActionKeyID(openReplayOperation, in.OrderID.String(), in.IdempotencyKey)
		raw, found, err := service.trail.ReplayAdminAction(ctx, replayKeyID)
		if err != nil {
			return Return{}, fmt.Errorf("reading the return's replay record: %w", err)
		}
		if found {
			var receipt OpenReceipt
			if err := audit.UnmarshalReceipt(raw, &receipt); err != nil {
				return Return{}, err
			}
			return service.Get(ctx, receipt.ReturnID)
		}
	}

	var opened Return
	err := storage.InTx(ctx, service.pool, func(tx pgx.Tx) error {
		queries := sqlcgen.New(tx)

		if err := queries.LockOrderForClaim(ctx, in.OrderID); err != nil {
			return fmt.Errorf("locking order for return: %w", err)
		}
		orderRow, err := queries.GetOrder(ctx, in.OrderID)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrOrderNotFound
		}
		if err != nil {
			return fmt.Errorf("reading order: %w", err)
		}
		if orderRow.Kind != order.KindProduct.String() {
			return ErrNotAProductOrder
		}
		if orderRow.Status != order.StatusPaid.String() {
			return ErrOrderNotPaid
		}

		row, err := queries.CreateOrderReturn(ctx, sqlcgen.CreateOrderReturnParams{
			OrderID:           in.OrderID,
			ReasonCode:        in.ReasonCode.String(),
			Notes:             in.Notes,
			RefundAmountPaise: orderRow.TotalPaise,
			OpenedByUserID:    in.OpenedByUserID,
		})
		if storage.IsSQLState(err, storage.SQLStateUniqueViolation) {
			return ErrReturnAlreadyOpen
		}
		if err != nil {
			return fmt.Errorf("opening return: %w", err)
		}

		opened, err = toReturn(row)
		if err != nil {
			return err
		}
		if err := recordTrail(ctx, tx, &in.OpenedByUserID, openReplayOperation, opened, map[string]string{
			"order_id":    in.OrderID.String(),
			"reason_code": in.ReasonCode.String(),
		}); err != nil {
			return err
		}
		if replayKeyID == uuid.Nil {
			return nil
		}
		return audit.RecordAdminActionTx(ctx, tx, in.OpenedByUserID, openReplayOperation, replayKeyID,
			OpenReceipt{ReturnID: opened.ID})
	})
	if err != nil {
		return Return{}, err
	}
	return opened, nil
}

// Approve moves REQUESTED → APPROVED: ops has decided to take the appliance back.
//
// NOTHING MOVES HERE EITHER — no credit, no returned_at, no change to orders.status. The
// appliance is still in the customer's home; money follows the goods, at Collect.
//
// IT TAKES THE ORDER-ROW LOCK FIRST, before it so much as reads the return
// (LockOrderForReturn — a single statement whose only lock is on orders). That is the same
// `SELECT … FOR UPDATE` internal/catalog.ClaimUnits takes as ITS first statement, and taking it
// here is what makes a return and a claim serialise on the same object: without it, a redelivered
// order.paid could be claiming units for this very order — stamping a fresh owner and warranty on
// a serial — at the instant a return on it is being approved.
func (service *Service) Approve(ctx context.Context, returnID, decidedByUserID uuid.UUID) (Return, error) {
	return service.decide(ctx, returnID, &decidedByUserID, "RETURN_APPROVE", "",
		func(orderStatus string, existing Return) (Status, error) {
			switch existing.Status {
			case StatusRequested:
				// The only legal from-state.
			case StatusApproved, StatusCollected, StatusRefunded, StatusRejected, StatusCancelled:
				return "", ErrInvalidTransition
			}
			if orderStatus != order.StatusPaid.String() {
				return "", ErrOrderNotPaid
			}
			return StatusApproved, nil
		})
}

// Reject moves REQUESTED → REJECTED. Terminal, and it drops the return out of
// order_returns_one_open_per_order so a later, better-founded return can still be opened.
// A reason is required — a refusal with no recorded reason is not a decision, it is a shrug.
func (service *Service) Reject(ctx context.Context, returnID, decidedByUserID uuid.UUID, reason string) (Return, error) {
	if reason == "" {
		return Return{}, fmt.Errorf("returns: a rejection must record a reason")
	}
	return service.decide(ctx, returnID, &decidedByUserID, "RETURN_REJECT", reason,
		func(_ string, existing Return) (Status, error) {
			switch existing.Status {
			case StatusRequested:
				// The only legal from-state.
			case StatusApproved, StatusCollected, StatusRefunded, StatusRejected, StatusCancelled:
				return "", ErrInvalidTransition
			}
			return StatusRejected, nil
		})
}

// Cancel closes a return nobody is going to complete — the customer changed their mind about
// changing their mind.
//
// Deliberately NOT allowed from COLLECTED or REFUNDED, even though the design's state table says
// "any open". Once Collect has run, money is on the books and the ledger is append-only: undoing
// it means writing an offsetting CREDIT_REDEEMED and deciding what happens to an appliance that
// is now physically in the workshop with returned_at stamped. That is a real decision nobody has
// made, and quietly flipping the status while the credit stands would make orders.status and the
// ledger disagree — the exact drift 00008's header exists to prevent.
func (service *Service) Cancel(ctx context.Context, returnID, decidedByUserID uuid.UUID) (Return, error) {
	return service.decide(ctx, returnID, &decidedByUserID, "RETURN_CANCEL", "",
		func(_ string, existing Return) (Status, error) {
			switch existing.Status {
			case StatusRequested, StatusApproved:
				// Nothing has moved yet, so there is nothing to unwind.
			case StatusCollected, StatusRefunded, StatusRejected, StatusCancelled:
				return "", ErrInvalidTransition
			}
			return StatusCancelled, nil
		})
}

// CollectInput is the appliance physically arriving back.
type CollectInput struct {
	ReturnID uuid.UUID
	// CollectedByUserID names the admin who overrode the flow by hand, and is nil for the normal
	// path — the pickup booking's own completion, where the actor is THE SYSTEM and there is
	// nobody to name. The audit row's actor_kind resolves to 'system' for that case, which is the
	// truth; naming the technician would imply an ops decision that never happened.
	CollectedByUserID *uuid.UUID
}

// Collect moves APPROVED → COLLECTED: the appliance is back, so the money follows. This is the
// ONE transition in this package that moves data, and everything it does happens in ONE
// storage.InTx — stamp, credit, refund, status — because any partial outcome is a lie somebody
// has to reconcile by hand:
//
//	returned_at without the credit  -> the customer has lost the appliance AND the money.
//	the credit without returned_at  -> the customer is refunded for a unit the system still
//	                                   believes they own, and the ledger's append-only trigger
//	                                   means that row can only be offset, never removed.
//
// WHAT IT STAMPS, AND WHAT IT POINTEDLY DOES NOT. product_units.returned_at is set. sold_at,
// owner_user_id and warranty_expires_at are LEFT INTACT (design §2, §3): the sale genuinely
// happened and the record of it is evidence, warranty_expires_at is documented in 00005 as a fact
// about the SALE rather than a live entitlement flag, and — the load-bearing part — leaving
// sold_at set is what keeps the unit OUT of the claim pool, since ClaimUnsoldProductUnits filters
// on `sold_at IS NULL`. Clearing it, as the older appliance-store spec's "released back to stock"
// sentence asked, would make the returned serial the OLDEST unsold row of its model and therefore
// the very next one claimed — and then unlinkable, because order_item_units_unit_unique permits
// one order line per serial forever. One return would poison that model indefinitely. The
// entitlement is extinguished by ADDING a fact, not by erasing one:
// `warranty_expires_at > now() AND returned_at IS NULL AND owner_user_id = <the claimant>`.
//
// DOUBLE-COLLECTION IS GUARDED BY A DB PREDICATE, NOT A GO CHECK. MarkOrderUnitsReturned's
// `WHERE returned_at IS NULL` either stamps rows or returns none, atomically, under its own row
// lock; zero rows is ErrAlreadyReturned. The status switch below reaches the same conclusion
// first in every path this slice can reach — both transactions serialise on the order row, so the
// loser sees COLLECTED — but a Go check alone is check-then-act and could not survive a future
// caller that does not hold that lock. Both answer with the SAME error, deliberately, so no
// caller can come to depend on which one fired.
//
// (Zero rows can in principle also mean "this order never claimed any units at all". That is
// unreachable for an order this far along: Approve refuses unless the order is PAID, and a PAID
// product order has been through catalog.ClaimUnits, which is all-or-nothing — an order whose
// claim failed was flipped to REFUNDED by RecordOutOfStockRefund and could never have been
// approved.)
func (service *Service) Collect(ctx context.Context, in CollectInput) (Return, error) {
	var collected Return
	err := storage.InTx(ctx, service.pool, func(tx pgx.Tx) error {
		queries := sqlcgen.New(tx)

		orderRow, existing, err := lockOrderThenReturn(ctx, queries, in.ReturnID)
		if err != nil {
			return err
		}
		switch existing.Status {
		case StatusApproved:
			// The only legal from-state.
		case StatusCollected, StatusRefunded:
			return ErrAlreadyReturned
		case StatusRequested, StatusRejected, StatusCancelled:
			return ErrInvalidTransition
		}

		stamped, err := queries.MarkOrderUnitsReturned(ctx, existing.OrderID)
		if err != nil {
			return fmt.Errorf("stamping returned units: %w", err)
		}
		if len(stamped) == 0 {
			return ErrAlreadyReturned
		}

		if err := ledger.RecordReturnCredit(ctx, tx, ledger.ReturnCredit{
			ReturnID:   existing.ID,
			OrderID:    existing.OrderID,
			CustomerID: orderRow.CustomerID,
			Amount:     existing.RefundAmount,
			Memo:       "appliance returned — refund owed; a human must process it via the Razorpay dashboard",
		}); err != nil {
			return err
		}

		// Guarded to PAID → REFUNDED by the query itself, exactly as MarkOrderPaid is guarded:
		// an order somebody else already refunded is left alone rather than regressed.
		if err := queries.MarkOrderRefunded(ctx, existing.OrderID); err != nil {
			return fmt.Errorf("marking order refunded: %w", err)
		}

		updated, err := queries.DecideOrderReturn(ctx, sqlcgen.DecideOrderReturnParams{
			ID: in.ReturnID, Status: StatusCollected.String(), DecidedByUserID: in.CollectedByUserID,
		})
		if err != nil {
			return fmt.Errorf("marking return collected: %w", err)
		}
		collected, err = toReturn(updated)
		if err != nil {
			return err
		}

		serials := make([]string, len(stamped))
		for index, unit := range stamped {
			serials[index] = unit.SerialNumber
		}
		return recordTrail(ctx, tx, in.CollectedByUserID, "RETURN_COLLECT", collected, map[string]string{
			"order_id":            existing.OrderID.String(),
			"units_returned":      fmt.Sprint(len(stamped)),
			"serial_numbers":      fmt.Sprint(serials),
			"credit_amount_paise": existing.RefundAmount.String(),
		})
	})
	if err != nil {
		return Return{}, err
	}
	return collected, nil
}

// RecordManualRefund moves COLLECTED → REFUNDED by recording the refund an OPERATOR already
// performed in the Razorpay dashboard, identified by its provider reference.
//
// IT DOES NOT CALL RAZORPAY (design §4, and both independent designs reached this separately).
// internal/razorpay exposes CreatePaymentLink and VerifyWebhook only; razorpay_webhook.go consumes
// `payment_link.paid` and there is no refund webhook consumer at all. Automating the call would
// mean writing "REFUNDED" on an API acknowledgement rather than on money having moved — the exact
// mistake internal/ledger.CaptureUPIPayment refuses on the way in ("we do NOT book REVENUE here —
// the money is not ours until it lands"), and symmetry demands we not book a refund until the
// money has left. Add an at-least-once outbox with no backoff ceiling driving a non-idempotent
// money-out call, plus Razorpay's own pending → processed settlement lag, and the failure mode is
// refunding twice with no reversal path.
//
// order_returns_provider_refund_idx turns the ops-side typo of pasting one refund id onto two
// returns into ErrDuplicateProviderReference rather than two recorded refunds for one movement of
// money. No savepoint: this transaction has nothing left to do after the UPDATE, so letting the
// unique violation abort it is exactly right.
func (service *Service) RecordManualRefund(ctx context.Context, returnID, decidedByUserID uuid.UUID, providerReference string) (Return, error) {
	if providerReference == "" {
		return Return{}, ErrRefundReferenceRequired
	}

	var refunded Return
	err := storage.InTx(ctx, service.pool, func(tx pgx.Tx) error {
		queries := sqlcgen.New(tx)

		_, existing, err := lockOrderThenReturn(ctx, queries, returnID)
		if err != nil {
			return err
		}
		switch existing.Status {
		case StatusCollected:
			// The only legal from-state: money must never be recorded as returned before the
			// appliance was.
		case StatusRequested, StatusApproved, StatusRefunded, StatusRejected, StatusCancelled:
			return ErrInvalidTransition
		}

		actor := decidedByUserID
		row, err := queries.RecordOrderReturnRefund(ctx, sqlcgen.RecordOrderReturnRefundParams{
			ID: returnID, RefundProviderReference: providerReference, DecidedByUserID: &actor,
		})
		if storage.IsSQLState(err, storage.SQLStateUniqueViolation) {
			return ErrDuplicateProviderReference
		}
		if errors.Is(err, pgx.ErrNoRows) {
			// The query's own `WHERE status = 'COLLECTED'` backstop, behind the switch above.
			return ErrInvalidTransition
		}
		if err != nil {
			return fmt.Errorf("recording manual refund: %w", err)
		}

		refunded, err = toReturn(row)
		if err != nil {
			return err
		}
		return recordTrail(ctx, tx, &actor, "RETURN_REFUND_RECORDED", refunded, map[string]string{
			"order_id":                  existing.OrderID.String(),
			"refund_provider_reference": providerReference,
			"refund_amount_paise":       existing.RefundAmount.String(),
		})
	})
	if err != nil {
		return Return{}, err
	}
	return refunded, nil
}

// Get reads one return. Unscoped — every caller of this package is an operator.
func (service *Service) Get(ctx context.Context, returnID uuid.UUID) (Return, error) {
	row, err := sqlcgen.New(service.pool).GetOrderReturn(ctx, returnID)
	if errors.Is(err, pgx.ErrNoRows) {
		return Return{}, ErrReturnNotFound
	}
	if err != nil {
		return Return{}, fmt.Errorf("reading return: %w", err)
	}
	return toReturn(row)
}

// decide is the shared body of the three transitions that only move the STATUS — approve, reject
// and cancel. Each supplies its own legality rule; the lock order (orders, then order_returns),
// the audit trail and the transaction boundary live here exactly once, so no future transition can
// accidentally take the two locks the other way round and deadlock against these.
func (service *Service) decide(
	ctx context.Context,
	returnID uuid.UUID,
	decidedByUserID *uuid.UUID,
	auditAction, notes string,
	legal func(orderStatus string, existing Return) (Status, error),
) (Return, error) {
	var decided Return
	err := storage.InTx(ctx, service.pool, func(tx pgx.Tx) error {
		queries := sqlcgen.New(tx)

		orderRow, existing, err := lockOrderThenReturn(ctx, queries, returnID)
		if err != nil {
			return err
		}
		next, err := legal(orderRow.Status, existing)
		if err != nil {
			return err
		}

		row, err := queries.DecideOrderReturn(ctx, sqlcgen.DecideOrderReturnParams{
			ID: returnID, Status: next.String(), DecidedByUserID: decidedByUserID, Notes: notes,
		})
		if err != nil {
			return fmt.Errorf("moving return to %s: %w", next, err)
		}
		decided, err = toReturn(row)
		if err != nil {
			return err
		}
		return recordTrail(ctx, tx, decidedByUserID, auditAction, decided, map[string]string{
			"order_id": existing.OrderID.String(),
			"from":     existing.Status.String(),
		})
	})
	if err != nil {
		return Return{}, err
	}
	return decided, nil
}

// lockOrderThenReturn takes the two row locks every return transaction needs, ALWAYS IN THIS
// ORDER: the ORDER row first (the same lock internal/catalog.ClaimUnits takes, so a return and a
// claim serialise on one object), then the RETURN row. A fixed global lock order is what makes
// two concurrent return transactions unable to deadlock against each other; there is exactly one
// caller shape for it precisely so nobody can reverse it.
func lockOrderThenReturn(ctx context.Context, queries *sqlcgen.Queries, returnID uuid.UUID) (sqlcgen.LockOrderForReturnRow, Return, error) {
	orderRow, err := queries.LockOrderForReturn(ctx, returnID)
	if errors.Is(err, pgx.ErrNoRows) {
		return sqlcgen.LockOrderForReturnRow{}, Return{}, ErrReturnNotFound
	}
	if err != nil {
		return sqlcgen.LockOrderForReturnRow{}, Return{}, fmt.Errorf("locking order for return: %w", err)
	}

	row, err := queries.GetOrderReturnForUpdate(ctx, returnID)
	if errors.Is(err, pgx.ErrNoRows) {
		return sqlcgen.LockOrderForReturnRow{}, Return{}, ErrReturnNotFound
	}
	if err != nil {
		return sqlcgen.LockOrderForReturnRow{}, Return{}, fmt.Errorf("reading return: %w", err)
	}
	existing, err := toReturn(row)
	if err != nil {
		return sqlcgen.LockOrderForReturnRow{}, Return{}, err
	}
	return orderRow, existing, nil
}

// recordTrail writes the audit row for a return transition INSIDE the caller's transaction, so
// the decision and the record of who made it commit together or not at all — the same discipline
// internal/ledger.DepositOnBehalf and RecordAdminCredit already follow for admin-decided money.
// actorUserID is nil for the system-driven collect step, which audit resolves to actor_kind
// 'system'; never substitute an operator for it.
func recordTrail(ctx context.Context, tx pgx.Tx, actorUserID *uuid.UUID, action string, subject Return, detail map[string]string) error {
	after := map[string]string{"status": subject.Status.String()}
	for field, value := range detail {
		after[field] = value
	}
	if err := audit.Record(ctx, tx, audit.Entry{
		ActorUserID: actorUserID,
		Action:      action,
		EntityType:  "order_return",
		EntityID:    subject.ID,
		After:       after,
	}); err != nil {
		return fmt.Errorf("writing audit trail: %w", err)
	}
	return nil
}

// toReturn is the ONE place a raw order_returns row becomes a typed Return — status and reason
// code go through ParseStatus/ParseReasonCode rather than being cast, so a value the database
// somehow holds and Go does not know about surfaces as an error here instead of flowing on as a
// silently unhandled state.
func toReturn(row sqlcgen.OrderReturn) (Return, error) {
	status, err := ParseStatus(row.Status)
	if err != nil {
		return Return{}, err
	}
	reason, err := ParseReasonCode(row.ReasonCode)
	if err != nil {
		return Return{}, err
	}
	converted := Return{
		ID: row.ID, OrderID: row.OrderID, Status: status, ReasonCode: reason, Notes: row.Notes,
		RefundAmount: row.RefundAmountPaise, OpenedByUserID: row.OpenedByUserID,
		DecidedByUserID: row.DecidedByUserID, PickupBookingID: row.PickupBookingID,
		RefundProviderReference: row.RefundProviderReference,
		CreatedAt:               row.CreatedAt.Time, UpdatedAt: row.UpdatedAt.Time, Version: row.Version,
	}
	if row.RefundPaidAt.Valid {
		paidAt := row.RefundPaidAt.Time
		converted.RefundPaidAt = &paidAt
	}
	return converted, nil
}
