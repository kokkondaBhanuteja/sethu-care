package catalog_test

import (
	"context"
	"errors"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/kokkondaBhanuteja/sethu-care/internal/catalog"
	"github.com/kokkondaBhanuteja/sethu-care/internal/money"
)

// Slice C3 — fulfilment (docs/superpowers/specs/2026-08-01-appliance-store-design.md). These
// tests exercise internal/catalog.ClaimUnits directly, the correctness-critical core of C3: a
// unit must never be sold twice, even under genuinely concurrent claims for the same model.
//
// Every test below FAILS against the code as it stood before this file's ClaimUnits existed —
// there was no such method to call, so none of this would even compile. Where a test also
// exercises a specific failure mode of a NAIVE implementation (no FOR UPDATE SKIP LOCKED, no
// all-or-nothing rollback, no idempotency guard, or recomputing warranty from the live model),
// that failure mode is called out in the test's own comment.

func execClaim(t *testing.T, pool *pgxpool.Pool, sql string, args ...any) {
	t.Helper()
	if _, err := pool.Exec(context.Background(), sql, args...); err != nil {
		t.Fatalf("seed exec: %v\n  %s", err, sql)
	}
}

// seedClaimableModel creates a sellable product model (category, draft, image, ActorID)
// receiving unitCount serial-numbered units — everything ClaimUnits needs on the catalogue side.
func seedClaimableModel(t *testing.T, catalogSvc *catalog.Catalog, pool *pgxpool.Pool, unitCount int, warrantyMonths int32) uuid.UUID {
	t.Helper()
	ctx := context.Background()

	categoryID := uuid.New()
	execClaim(t, pool, "INSERT INTO categories (id, name, slug) VALUES ($1, 'Appliances', $2)", categoryID, "appliances-"+categoryID.String()[:8])
	adminID := uuid.New()
	execClaim(t, pool, "INSERT INTO users (id, phone, name, role) VALUES ($1, $2, 'Admin', 'ADMIN')", adminID, "+9199"+adminID.String()[:8])

	model, err := catalogSvc.CreateProductModel(ctx, catalog.NewProductModel{
		CategoryID: categoryID, Brand: "Whirlpool", Model: "WM-" + uuid.NewString()[:8],
		WarrantyMonths: warrantyMonths, ListPrice: money.MustFromRupees("15999"), Description: "d", ActorID: adminID,
	})
	if err != nil {
		t.Fatalf("CreateProductModel: %v", err)
	}
	if _, err := catalogSvc.AddProductImage(ctx, model.ID, "sethu-care/products/claim/1", adminID); err != nil {
		t.Fatalf("AddProductImage: %v", err)
	}

	if unitCount > 0 {
		serials := make([]string, unitCount)
		for index := range serials {
			serials[index] = "SN-" + uuid.NewString()[:10]
		}
		if _, err := catalogSvc.ReceiveStock(ctx, model.ID, serials, adminID); err != nil {
			t.Fatalf("ReceiveStock: %v", err)
		}
	}
	return model.ID
}

// seedOrderForModel creates a customer and a PAID product order with one line wanting `quantity`
// of productModelID — everything ClaimUnits needs on the order side, seeded directly (mirrors
// internal/httpapi's webhookEnv.seedProductOrderPayment) rather than through checkout/payment,
// since this file is testing ClaimUnits in isolation.
func seedOrderForModel(t *testing.T, pool *pgxpool.Pool, productModelID uuid.UUID, quantity int32) (orderID, customerID uuid.UUID) {
	t.Helper()
	customerID = uuid.New()
	execClaim(t, pool, "INSERT INTO users (id, phone, name, role) VALUES ($1, $2, 'C', 'CUSTOMER')", customerID, "+9190"+customerID.String()[:8])
	orderID = uuid.New()
	execClaim(t, pool, "INSERT INTO orders (id, customer_id, total_paise, kind, status) VALUES ($1, $2, 0, 'PRODUCT', 'PAID')", orderID, customerID)
	execClaim(t, pool,
		"INSERT INTO order_items (order_id, product_model_id, quantity, unit_price_paise, line_total_paise) VALUES ($1, $2, $3, 0, 0)",
		orderID, productModelID, quantity)
	return orderID, customerID
}

func countSoldUnits(t *testing.T, pool *pgxpool.Pool, productModelID uuid.UUID) int {
	t.Helper()
	var count int
	if err := pool.QueryRow(context.Background(),
		"SELECT count(*) FROM product_units WHERE product_model_id=$1 AND sold_at IS NOT NULL", productModelID).Scan(&count); err != nil {
		t.Fatal(err)
	}
	return count
}

func countDistinctOwners(t *testing.T, pool *pgxpool.Pool, productModelID uuid.UUID) int {
	t.Helper()
	var count int
	if err := pool.QueryRow(context.Background(),
		"SELECT count(DISTINCT owner_user_id) FROM product_units WHERE product_model_id=$1 AND owner_user_id IS NOT NULL", productModelID).Scan(&count); err != nil {
		t.Fatal(err)
	}
	return count
}

// ---------------------------------------------------------------------------
// 1. THE CONCURRENCY TEST. Ten orders race for five units of the same model — the exact scenario
// the design doc calls out: "two customers can both hold a payment link for the last washing
// machine." FAILS against a naive claim (a plain SELECT + UPDATE with no FOR UPDATE SKIP LOCKED,
// or a claim that reads availability with one query and writes with another): under real
// concurrency that either double-assigns a serial to two owners (the CHECK constraint would then
// abort SOME transaction, but not necessarily in a way that leaves exactly 5 winners) or races
// two claims onto the same row. This asserts the outcome PRECISELY: exactly 5 of 10 succeed, the
// other 5 get ErrOutOfStock cleanly, every sold unit has exactly one owner, and there are no
// duplicate serials among the winners.
// ---------------------------------------------------------------------------
func TestClaimUnitsIsSafeUnderConcurrentClaims(t *testing.T) {
	catalogSvc, pool := newCatalog(t)
	ctx := context.Background()
	const availableUnits = 5
	const competingOrders = 10
	productModelID := seedClaimableModel(t, catalogSvc, pool, availableUnits, 12)

	type order struct {
		orderID, customerID uuid.UUID
	}
	orders := make([]order, competingOrders)
	for index := range orders {
		orderID, customerID := seedOrderForModel(t, pool, productModelID, 1)
		orders[index] = order{orderID: orderID, customerID: customerID}
	}

	results := make([]error, competingOrders)
	var startingLine sync.WaitGroup
	startingLine.Add(1)
	var claims sync.WaitGroup
	for index := range orders {
		claims.Add(1)
		go func(index int) {
			defer claims.Done()
			startingLine.Wait()
			_, err := catalogSvc.ClaimUnits(ctx, catalog.ClaimInput{
				OrderID: orders[index].orderID, CustomerID: orders[index].customerID,
				Lines: []catalog.ClaimLine{{ProductModelID: productModelID, Quantity: 1}},
			})
			results[index] = err
		}(index)
	}
	startingLine.Done()
	claims.Wait()

	var succeeded, outOfStock int
	for index, err := range results {
		switch {
		case err == nil:
			succeeded++
		case errors.Is(err, catalog.ErrOutOfStock):
			outOfStock++
		default:
			t.Errorf("claim %d returned an unexpected error: %v", index, err)
		}
	}
	if succeeded != availableUnits {
		t.Errorf("succeeded claims = %d, want exactly %d (the available stock)", succeeded, availableUnits)
	}
	if outOfStock != competingOrders-availableUnits {
		t.Errorf("ErrOutOfStock claims = %d, want exactly %d", outOfStock, competingOrders-availableUnits)
	}

	if got := countSoldUnits(t, pool, productModelID); got != availableUnits {
		t.Errorf("sold units after the race = %d, want exactly %d — a unit was sold twice or not at all", got, availableUnits)
	}
	if got := countDistinctOwners(t, pool, productModelID); got != availableUnits {
		t.Errorf("distinct owners after the race = %d, want exactly %d — no unit may have two owners, and no owner may hold a unit sold to someone else", got, availableUnits)
	}
}

// ---------------------------------------------------------------------------
// 2. Stock ran out: the claim fails loudly (ErrOutOfStock) and, critically, ALL-OR-NOTHING —
// even the line with plenty of stock is rolled back. FAILS against a per-line claim that commits
// each line as it succeeds: that would leave the customer owning HALF their order (a real unit
// with a real warranty) while the rest silently vanished, exactly the "worst possible outcome"
// the design doc warns against.
// ---------------------------------------------------------------------------
func TestClaimUnitsIsAllOrNothingAcrossTheWholeOrder(t *testing.T) {
	catalogSvc, pool := newCatalog(t)
	ctx := context.Background()

	plentifulModel := seedClaimableModel(t, catalogSvc, pool, 3, 12) // 3 in stock, order wants 1
	emptyModel := seedClaimableModel(t, catalogSvc, pool, 0, 12)     // 0 in stock, order wants 1

	customerID := uuid.New()
	execClaim(t, pool, "INSERT INTO users (id, phone, name, role) VALUES ($1, $2, 'C', 'CUSTOMER')", customerID, "+9190"+customerID.String()[:8])
	orderID := uuid.New()
	execClaim(t, pool, "INSERT INTO orders (id, customer_id, total_paise, kind, status) VALUES ($1, $2, 0, 'PRODUCT', 'PAID')", orderID, customerID)
	execClaim(t, pool, "INSERT INTO order_items (order_id, product_model_id, quantity, unit_price_paise, line_total_paise) VALUES ($1, $2, 1, 0, 0)", orderID, plentifulModel)
	execClaim(t, pool, "INSERT INTO order_items (order_id, product_model_id, quantity, unit_price_paise, line_total_paise) VALUES ($1, $2, 1, 0, 0)", orderID, emptyModel)

	_, err := catalogSvc.ClaimUnits(ctx, catalog.ClaimInput{
		OrderID: orderID, CustomerID: customerID,
		Lines: []catalog.ClaimLine{
			{ProductModelID: plentifulModel, Quantity: 1},
			{ProductModelID: emptyModel, Quantity: 1},
		},
	})
	if !errors.Is(err, catalog.ErrOutOfStock) {
		t.Fatalf("ClaimUnits error = %v, want ErrOutOfStock", err)
	}

	if got := countSoldUnits(t, pool, plentifulModel); got != 0 {
		t.Errorf("sold units of the PLENTIFUL model after a failed claim = %d, want 0 — the whole order must roll back, not just the short line", got)
	}
}

// ---------------------------------------------------------------------------
// 3. Idempotent replay: order.paid is at-least-once (internal/outbox's own contract). A
// redelivered event must not claim a second unit. FAILS against a claim with no "already
// claimed" guard: a redelivery would run ClaimUnsoldProductUnits again and hand the customer a
// SECOND appliance for one payment.
// ---------------------------------------------------------------------------
func TestClaimUnitsIsIdempotentOnReplay(t *testing.T) {
	catalogSvc, pool := newCatalog(t)
	ctx := context.Background()
	productModelID := seedClaimableModel(t, catalogSvc, pool, 3, 12)
	orderID, customerID := seedOrderForModel(t, pool, productModelID, 1)

	in := catalog.ClaimInput{
		OrderID: orderID, CustomerID: customerID,
		Lines: []catalog.ClaimLine{{ProductModelID: productModelID, Quantity: 1}},
	}

	first, err := catalogSvc.ClaimUnits(ctx, in)
	if err != nil {
		t.Fatalf("first ClaimUnits: %v", err)
	}
	if first.AlreadyClaimed {
		t.Fatalf("first claim reported AlreadyClaimed=true, want false")
	}
	if len(first.Units) != 1 {
		t.Fatalf("first claim units = %d, want 1", len(first.Units))
	}

	second, err := catalogSvc.ClaimUnits(ctx, in)
	if err != nil {
		t.Fatalf("replayed ClaimUnits: %v", err)
	}
	if !second.AlreadyClaimed {
		t.Errorf("replayed claim reported AlreadyClaimed=false, want true")
	}
	if len(second.Units) != 1 || second.Units[0].ProductUnitID != first.Units[0].ProductUnitID {
		t.Errorf("replayed claim units = %+v, want the SAME unit as the first claim %+v", second.Units, first.Units)
	}

	if got := countSoldUnits(t, pool, productModelID); got != 1 {
		t.Errorf("sold units after a replayed claim = %d, want exactly 1 — the replay must not claim a second unit", got)
	}

	var applianceSoldCount int
	if err := pool.QueryRow(ctx,
		"SELECT count(*) FROM outbox WHERE event_type='appliance.sold' AND aggregate_id=$1", first.Units[0].ProductUnitID).
		Scan(&applianceSoldCount); err != nil {
		t.Fatal(err)
	}
	if applianceSoldCount != 1 {
		t.Errorf("appliance.sold events for the claimed unit = %d, want exactly 1 (the replay must not re-publish)", applianceSoldCount)
	}
}

// ---------------------------------------------------------------------------
// 4. Warranty is computed ONCE, from warranty_months as it stood AT SALE TIME, and never
// recomputed. FAILS against an implementation that reads product_units.warranty_expires_at
// live from a JOIN to product_models instead of a stored column, or that recomputes it on every
// read: editing the model's warranty_months after the sale would then silently change what a
// customer who already bought the appliance is entitled to — exactly the bug the schema comment
// on product_units.warranty_expires_at exists to prevent.
// ---------------------------------------------------------------------------
func TestClaimUnitsWarrantyIsFixedAtSaleTimeNotRecomputed(t *testing.T) {
	catalogSvc, pool := newCatalog(t)
	ctx := context.Background()
	productModelID := seedClaimableModel(t, catalogSvc, pool, 1, 12) // 12-month warranty at sale time
	orderID, customerID := seedOrderForModel(t, pool, productModelID, 1)

	before := time.Now()
	result, err := catalogSvc.ClaimUnits(ctx, catalog.ClaimInput{
		OrderID: orderID, CustomerID: customerID,
		Lines: []catalog.ClaimLine{{ProductModelID: productModelID, Quantity: 1}},
	})
	if err != nil {
		t.Fatalf("ClaimUnits: %v", err)
	}
	claimedAt := result.Units[0].WarrantyExpiresAt

	// Sanity: ~12 months out from claim time, not some unrelated value.
	wantAround := before.AddDate(0, 12, 0)
	if diff := claimedAt.Sub(wantAround); diff < -time.Hour || diff > time.Hour {
		t.Fatalf("warranty_expires_at = %v, want close to %v (12 months from claim)", claimedAt, wantAround)
	}

	// Now the admin edits the model's warranty down to 1 month — a real scenario (a warranty term
	// getting corrected in the catalogue after units already shipped under the old term).
	model, err := catalogSvc.GetProductModel(ctx, productModelID)
	if err != nil {
		t.Fatalf("GetProductModel: %v", err)
	}
	adminID := uuid.New()
	execClaim(t, pool, "INSERT INTO users (id, phone, name, role) VALUES ($1, $2, 'Admin2', 'ADMIN')", adminID, "+9199"+adminID.String()[:8])
	if _, err := catalogSvc.UpdateProductModel(ctx, productModelID, catalog.ProductModelUpdate{
		Brand: model.Brand, Model: model.Model, WarrantyMonths: 1,
		ListPrice: model.ListPrice, Description: model.Description, IsSellable: model.IsSellable,
		ActorID: adminID,
	}); err != nil {
		t.Fatalf("UpdateProductModel: %v", err)
	}

	// The ALREADY-SOLD unit's warranty must be untouched by the model edit.
	var stillWarrantyExpiresAt time.Time
	if err := pool.QueryRow(ctx, "SELECT warranty_expires_at FROM product_units WHERE id=$1", result.Units[0].ProductUnitID).
		Scan(&stillWarrantyExpiresAt); err != nil {
		t.Fatal(err)
	}
	if !stillWarrantyExpiresAt.Equal(claimedAt) {
		t.Errorf("warranty_expires_at after editing the model = %v, want unchanged at %v (the entitlement is a fact about the SALE, not the model)",
			stillWarrantyExpiresAt, claimedAt)
	}
}
