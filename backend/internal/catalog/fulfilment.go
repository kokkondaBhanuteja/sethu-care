package catalog

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/kokkondaBhanuteja/sethu-care/internal/storage"
	"github.com/kokkondaBhanuteja/sethu-care/internal/storage/sqlcgen"
	"github.com/kokkondaBhanuteja/sethu-care/internal/topics"
)

// Slice C3 — fulfilment: turning a paid product order into an owned, warranted appliance
// (docs/superpowers/specs/2026-08-01-appliance-store-design.md). This is the module the design
// doc calls "Products & Warranty" — it lives in catalog because catalog already owns
// product_models/product_units outright (see this package's own CLAUDE.md), and the correctness
// property this file exists for ("a unit must never be sold twice") is a fact about THOSE two
// tables, not about orders or payments.
//
// istZone mirrors internal/booking/hours.go's istOffset exactly (same value, same reasoning: a
// fixed +05:30, never time.LoadLocation — a scratch container without tzdata must not fail to
// stamp a warranty). Duplicated rather than imported: catalog and booking are siblings (both
// cores), and importing booking here for one constant would be a real new coupling for a single
// time.Location value neither package's public API needs to share.
var istZone = time.FixedZone("IST", int((5*time.Hour + 30*time.Minute).Seconds()))

// ErrOutOfStock means fewer unsold units exist RIGHT NOW than the order needs — the race
// internal/order's ErrInsufficientStock doc describes: checkout only ever CHECKS stock, never
// reserves it, so two customers can both hold a payment link for the last unit. ClaimUnits is
// where that race resolves, and it resolves by refusing loudly: the whole claim is all-or-
// nothing across every line of the order (see ClaimUnits' own doc), so ANY line running short
// rolls back EVERYTHING — never a half-claimed order. The caller's job on this error is to make
// the customer whole (internal/ledger.RecordOutOfStockRefund), never to retry into a partial sale.
var ErrOutOfStock = errors.New("catalog: not enough stock to fulfil this order")

// ClaimLine is one product model and quantity from a paid order — internal/app's order.paid
// consumer builds these from order.Service.Get's Lines.
type ClaimLine struct {
	ProductModelID uuid.UUID
	Quantity       int32
}

// ClaimInput is a paid product order's lines, ready to be turned into owned, serial-numbered
// appliances.
type ClaimInput struct {
	OrderID    uuid.UUID
	CustomerID uuid.UUID
	Lines      []ClaimLine
}

// ClaimedUnit is one appliance this call (or an earlier, idempotent-replay-detected call) sold.
type ClaimedUnit struct {
	ProductUnitID     uuid.UUID
	ProductModelID    uuid.UUID
	SerialNumber      string
	WarrantyExpiresAt time.Time
}

// ClaimResult is what ClaimUnits produces.
type ClaimResult struct {
	Units []ClaimedUnit
	// AlreadyClaimed is true when this order was already fully claimed by an earlier, successful
	// call (a redelivered order.paid event) — Units is the PRIOR result, and nothing was written
	// or re-published this time. The caller (internal/app) uses this only to decide whether to
	// log a redelivery; the claimed units themselves are handled identically either way.
	AlreadyClaimed bool
}

// applianceSoldEvent is appliance.sold's payload — one event per claimed serial, so a consumer
// (the delivery-booking auto-creator) never has to fan a single event out itself.
type applianceSoldEvent struct {
	OrderID           uuid.UUID `json:"order_id"`
	ProductUnitID     uuid.UUID `json:"product_unit_id"`
	ProductModelID    uuid.UUID `json:"product_model_id"`
	CustomerID        uuid.UUID `json:"customer_id"`
	SerialNumber      string    `json:"serial_number"`
	WarrantyExpiresAt time.Time `json:"warranty_expires_at"`
}

// ClaimUnits is slice C3's correctness-critical core: on a product order's payment confirmed,
// claim `quantity` unsold product_units of each line's model, stamp ownership/sale-time/warranty
// expiry, and emit appliance.sold — for EVERY line, in ONE transaction.
//
// RACE-SAFETY. Two payments for the last unit of a model can genuinely race (checkout never
// reserves stock — see internal/order's ErrInsufficientStock doc), and this is the ONE place
// that race resolves. ClaimUnsoldProductUnits' `FOR UPDATE SKIP LOCKED` is the standard Postgres
// work-queue claim: it locks the rows THIS transaction is about to take, for the duration of the
// transaction, and a second, genuinely concurrent ClaimUnits call for the SAME model sees only
// what is left — it never blocks on the first call and never double-picks a row the first call
// already has locked. Unlike CaptureUPIPayment's revenue race (internal/ledger — a check-then-
// insert two callers can both pass), there is no unique-index-plus-savepoint dance needed here:
// SKIP LOCKED prevents the double-claim from ever being attempted, rather than catching it after
// the fact. If fewer than the needed rows come back unlocked, that is an honest "not enough
// stock exists right now", not a race to recover from — ErrOutOfStock, and the whole transaction
// (every line, not just the short one) rolls back, so a partially-claimed order can never exist.
//
// KNOWN, ACCEPTED CONSERVATIVE LIMITATION (C3 review minor): SKIP LOCKED skips a row locked by
// ANOTHER open transaction — including one that will go on to ROLL BACK (e.g. a different order
// for the same model that fails a LATER line and unwinds everything, including units this
// transaction had already provisionally locked). While that other transaction is still open, its
// locked rows are invisible to this one, so this claim can see fewer than truly-available units
// and take a SPURIOUS ErrOutOfStock — an unnecessary internal/ledger.RecordOutOfStockRefund for
// an order that could have been fulfilled a moment later. This is deliberately left as-is: the
// failure direction is conservative (a customer is refunded and can re-buy; nothing is ever
// double-sold), the window is only as wide as one transaction's lifetime, and closing it would
// mean holding order-level locks across every line's claim attempt — real added contention for a
// rare, self-correcting edge case, not a customer-visible correctness bug.
//
// IDEMPOTENCY. order.paid delivery is at-least-once (see internal/outbox's own contract), so a
// redelivered event must not claim a second unit. ClaimUnits' claim is all-or-nothing across the
// WHOLE order in one transaction, so "this order already has ANY order_item_units row" implies
// EVERY line was already fully claimed — that single check (ListClaimedUnitsForOrder) is the
// entire idempotency guard; no per-line bookkeeping, no partial-claim state to reconcile.
//
// WARRANTY. warranty_expires_at is computed ONCE here, from each model's warranty_months AS IT
// READS AT THIS INSTANT inside this transaction, then written verbatim — never recomputed later.
// Editing a model's warranty_months after this call changes nothing about units already sold
// (see product_units.warranty_expires_at's own schema comment for why that is deliberate).
func (catalog *Catalog) ClaimUnits(ctx context.Context, in ClaimInput) (ClaimResult, error) {
	var result ClaimResult
	err := storage.InTx(ctx, catalog.pool, func(tx pgx.Tx) error {
		queries := sqlcgen.New(tx)

		// SERIALISES THIS ORDER'S CLAIM (C3 review IMPORTANT 1). ListClaimedUnitsForOrder below is
		// check-then-act; on its own it stops a SEQUENTIAL redelivery (one worker, one row at a
		// time) but not two GENUINELY CONCURRENT claims for the SAME order — a real state, not a
		// hypothetical: internal/ledger.CaptureUPIPayment's own doc describes a concurrent capture
		// race that can leave TWO order.paid outbox rows for one order, and two outbox WORKER
		// INSTANCES (the scaling property internal/outbox's package doc describes) could each pick
		// up one of those rows and call ClaimUnits at the same instant. FOR UPDATE here blocks the
		// second call until the first's transaction resolves, so by the time it proceeds,
		// ListClaimedUnitsForOrder is guaranteed to see whatever the first call committed.
		// TestClaimUnitsIsSafeUnderConcurrentClaimsForTheSameOrder exercises this directly.
		if err := queries.LockOrderForClaim(ctx, in.OrderID); err != nil {
			return fmt.Errorf("locking order for claim: %w", err)
		}

		existing, err := queries.ListClaimedUnitsForOrder(ctx, in.OrderID)
		if err != nil {
			return fmt.Errorf("checking existing claim: %w", err)
		}
		if len(existing) > 0 {
			units := make([]ClaimedUnit, len(existing))
			for index, row := range existing {
				units[index] = ClaimedUnit{
					ProductUnitID: row.ProductUnitID, ProductModelID: row.ProductModelID,
					SerialNumber: row.SerialNumber, WarrantyExpiresAt: row.WarrantyExpiresAt.Time,
				}
			}
			result = ClaimResult{Units: units, AlreadyClaimed: true}
			return nil
		}

		now := time.Now().In(istZone)
		var claimed []ClaimedUnit
		for _, line := range in.Lines {
			model, err := queries.GetProductModel(ctx, line.ProductModelID)
			if errors.Is(err, pgx.ErrNoRows) {
				return ErrProductModelNotFound
			}
			if err != nil {
				return fmt.Errorf("reading product model %s: %w", line.ProductModelID, err)
			}

			orderItem, err := queries.GetOrderItemByOrderAndModel(ctx, sqlcgen.GetOrderItemByOrderAndModelParams{
				OrderID: in.OrderID, ProductModelID: line.ProductModelID,
			})
			if errors.Is(err, pgx.ErrNoRows) {
				return fmt.Errorf("catalog: order %s has no line for product model %s", in.OrderID, line.ProductModelID)
			}
			if err != nil {
				return fmt.Errorf("reading order item: %w", err)
			}

			candidates, err := queries.ClaimUnsoldProductUnits(ctx, sqlcgen.ClaimUnsoldProductUnitsParams{
				ProductModelID: line.ProductModelID, RowLimit: line.Quantity,
			})
			if err != nil {
				return fmt.Errorf("claiming units: %w", err)
			}
			if len(candidates) < int(line.Quantity) {
				return ErrOutOfStock
			}

			warrantyExpiresAt := now.AddDate(0, int(model.WarrantyMonths), 0)
			soldAt := pgtype.Timestamptz{Time: now, Valid: true}
			warrantyExpiresAtParam := pgtype.Timestamptz{Time: warrantyExpiresAt, Valid: true}
			ownerUserID := in.CustomerID

			for _, candidate := range candidates {
				updated, err := queries.MarkProductUnitSold(ctx, sqlcgen.MarkProductUnitSoldParams{
					ID: candidate.ID, OwnerUserID: &ownerUserID,
					SoldAt: soldAt, WarrantyExpiresAt: warrantyExpiresAtParam,
				})
				if err != nil {
					return fmt.Errorf("stamping sold unit %s: %w", candidate.ID, err)
				}

				if err := queries.InsertOrderItemUnit(ctx, sqlcgen.InsertOrderItemUnitParams{
					OrderItemID: orderItem.ID, ProductUnitID: candidate.ID,
				}); err != nil {
					return fmt.Errorf("linking claimed unit %s: %w", candidate.ID, err)
				}

				payload, err := json.Marshal(applianceSoldEvent{
					OrderID: in.OrderID, ProductUnitID: updated.ID, ProductModelID: updated.ProductModelID,
					CustomerID: in.CustomerID, SerialNumber: updated.SerialNumber,
					WarrantyExpiresAt: warrantyExpiresAt,
				})
				if err != nil {
					return fmt.Errorf("marshalling appliance.sold: %w", err)
				}
				if err := queries.InsertOutboxEvent(ctx, sqlcgen.InsertOutboxEventParams{
					AggregateType: "product_unit", AggregateID: updated.ID,
					EventType: topics.ApplianceSold.String(), Payload: payload,
				}); err != nil {
					return fmt.Errorf("writing appliance.sold: %w", err)
				}

				claimed = append(claimed, ClaimedUnit{
					ProductUnitID: updated.ID, ProductModelID: updated.ProductModelID,
					SerialNumber: updated.SerialNumber, WarrantyExpiresAt: warrantyExpiresAt,
				})
			}
		}

		result = ClaimResult{Units: claimed}
		return nil
	})
	if err != nil {
		return ClaimResult{}, err
	}
	return result, nil
}

// GetActiveVariantForServiceSlug is the delivery-and-install booking's variant lookup
// (internal/app's appliance.sold consumer) — by the seed's service SLUG rather than a hardcoded
// id, so it keeps resolving after a fresh seed run. See the underlying query's own doc for why
// "the cheapest active variant" is a safe simplification for a service seeded with exactly one.
func (catalog *Catalog) GetActiveVariantForServiceSlug(ctx context.Context, serviceSlug string) (Variant, error) {
	row, err := sqlcgen.New(catalog.pool).GetActiveVariantByServiceSlug(ctx, serviceSlug)
	if errors.Is(err, pgx.ErrNoRows) {
		return Variant{}, ErrServiceNotFound
	}
	if err != nil {
		return Variant{}, fmt.Errorf("reading installation variant for %q: %w", serviceSlug, err)
	}
	return Variant{ID: row.ID, Price: row.BasePricePaise}, nil
}
