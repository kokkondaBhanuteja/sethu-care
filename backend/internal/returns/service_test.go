// Slice C4 — returns and refunds (docs/superpowers/specs/2026-08-03-appliance-returns-design.md).
//
// These are the "tests that would actually catch a regression" the design names by number. Where
// a test pins a specific failure mode of the OBVIOUS implementation — reusing the order-grained
// CreditExistsForOrder guard, releasing a returned unit back to stock, a Go-side double-collection
// check, a split transaction — that failure mode is spelled out in the test's own comment, along
// with what it would produce instead of the asserted outcome.
package returns_test

import (
	"context"
	"errors"
	"sync"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/kokkondaBhanuteja/sethu-care/internal/catalog"
	"github.com/kokkondaBhanuteja/sethu-care/internal/money"
	"github.com/kokkondaBhanuteja/sethu-care/internal/returns"
	"github.com/kokkondaBhanuteja/sethu-care/internal/storage/storagetest"
)

const migrationsDir = "../../db/migrations"

// listPrice is what every seeded model sells for; a seeded order's total is this times the
// quantity, and therefore what a full return credits back (design §6: full refunds only).
var listPrice = money.MustFromRupees("15999")

type returnEnv struct {
	pool       *pgxpool.Pool
	catalogSvc *catalog.Catalog
	service    *returns.Service
	adminID    uuid.UUID
}

func newReturnEnv(t *testing.T) returnEnv {
	t.Helper()
	pool := storagetest.NewPool(t, migrationsDir)
	env := returnEnv{
		pool:       pool,
		catalogSvc: catalog.New(pool),
		service:    returns.NewService(pool),
		adminID:    uuid.New(),
	}
	env.exec(t, "INSERT INTO users (id, phone, name, role) VALUES ($1, $2, 'Ops', 'ADMIN')",
		env.adminID, "+9199"+env.adminID.String()[:8])
	return env
}

func (env returnEnv) exec(t *testing.T, sql string, args ...any) {
	t.Helper()
	if _, err := env.pool.Exec(context.Background(), sql, args...); err != nil {
		t.Fatalf("seed exec: %v\n  %s", err, sql)
	}
}

func (env returnEnv) count(t *testing.T, sql string, args ...any) int {
	t.Helper()
	var total int
	if err := env.pool.QueryRow(context.Background(), sql, args...).Scan(&total); err != nil {
		t.Fatalf("counting (%s): %v", sql, err)
	}
	return total
}

// seedSellableModel creates a sellable product model carrying unitCount serial-numbered units.
func (env returnEnv) seedSellableModel(t *testing.T, unitCount int) uuid.UUID {
	t.Helper()
	ctx := context.Background()

	categoryID := uuid.New()
	env.exec(t, "INSERT INTO categories (id, name, slug) VALUES ($1, 'Appliances', $2)",
		categoryID, "appliances-"+categoryID.String()[:8])

	model, err := env.catalogSvc.CreateProductModel(ctx, catalog.NewProductModel{
		CategoryID: categoryID, Brand: "Whirlpool", Model: "WM-" + uuid.NewString()[:8],
		WarrantyMonths: 12, ListPrice: listPrice, Description: "d", ActorID: env.adminID,
	})
	if err != nil {
		t.Fatalf("CreateProductModel: %v", err)
	}
	if _, err := env.catalogSvc.AddProductImage(ctx, model.ID, "sethu-care/products/return/1", env.adminID); err != nil {
		t.Fatalf("AddProductImage: %v", err)
	}
	env.receiveStock(t, model.ID, unitCount)
	return model.ID
}

func (env returnEnv) receiveStock(t *testing.T, productModelID uuid.UUID, unitCount int) {
	t.Helper()
	if unitCount == 0 {
		return
	}
	serials := make([]string, unitCount)
	for index := range serials {
		serials[index] = "SN-" + uuid.NewString()[:10]
	}
	if _, err := env.catalogSvc.ReceiveStock(context.Background(), productModelID, serials, env.adminID); err != nil {
		t.Fatalf("ReceiveStock: %v", err)
	}
}

// seedPaidOrder writes a PAID PRODUCT order for a fresh customer, with one line for `quantity` of
// productModelID, priced at listPrice. It does NOT claim units — claimOrder does that, so a test
// can observe the order in either state.
func (env returnEnv) seedPaidOrder(t *testing.T, productModelID uuid.UUID, quantity int32) (orderID, customerID uuid.UUID) {
	t.Helper()
	customerID = uuid.New()
	env.exec(t, "INSERT INTO users (id, phone, name, role) VALUES ($1, $2, 'Buyer', 'CUSTOMER')",
		customerID, "+9190"+customerID.String()[:8])

	addressID := uuid.New()
	env.exec(t, `INSERT INTO addresses (id, user_id, line1, city, pincode, geog)
		VALUES ($1, $2, '1 Rd', 'Bengaluru', '560001', ST_MakePoint(77.59,12.97)::geography)`, addressID, customerID)

	orderID = uuid.New()
	total := listPrice.Mul(int(quantity))
	env.exec(t, `INSERT INTO orders (id, customer_id, total_paise, kind, status, delivery_address_id)
		VALUES ($1, $2, $3, 'PRODUCT', 'PAID', $4)`, orderID, customerID, total.Paise(), addressID)
	env.exec(t, `INSERT INTO order_items (order_id, product_model_id, quantity, unit_price_paise, line_total_paise)
		VALUES ($1, $2, $3, $4, $5)`, orderID, productModelID, quantity, listPrice.Paise(), total.Paise())
	return orderID, customerID
}

// claimOrder runs the REAL fulfilment path (internal/catalog.ClaimUnits), so the order_item_units
// bridge rows a return has to find are written exactly the way production writes them.
func (env returnEnv) claimOrder(t *testing.T, orderID, customerID, productModelID uuid.UUID, quantity int32) catalog.ClaimResult {
	t.Helper()
	result, err := env.catalogSvc.ClaimUnits(context.Background(), catalog.ClaimInput{
		OrderID: orderID, CustomerID: customerID,
		Lines: []catalog.ClaimLine{{ProductModelID: productModelID, Quantity: quantity}},
	})
	if err != nil {
		t.Fatalf("ClaimUnits: %v", err)
	}
	return result
}

// seedApprovedReturn takes a fresh model + paid + claimed order all the way to an APPROVED return
// — the state every money-moving assertion below starts from.
func (env returnEnv) seedApprovedReturn(t *testing.T, unitCount int) (returned returns.Return, orderID, customerID, productModelID uuid.UUID, claimed catalog.ClaimResult) {
	t.Helper()
	ctx := context.Background()

	productModelID = env.seedSellableModel(t, unitCount)
	orderID, customerID = env.seedPaidOrder(t, productModelID, int32(unitCount))
	claimed = env.claimOrder(t, orderID, customerID, productModelID, int32(unitCount))

	opened, err := env.service.Open(ctx, returns.OpenInput{
		OrderID: orderID, ReasonCode: returns.ReasonDefective,
		Notes: "will not spin", OpenedByUserID: env.adminID,
	})
	if err != nil {
		t.Fatalf("Open: %v", err)
	}
	approved, err := env.service.Approve(ctx, opened.ID, env.adminID)
	if err != nil {
		t.Fatalf("Approve: %v", err)
	}
	if approved.Status != returns.StatusApproved {
		t.Fatalf("status after Approve = %q, want APPROVED", approved.Status)
	}
	return approved, orderID, customerID, productModelID, claimed
}

func (env returnEnv) returnCreditCount(t *testing.T, returnID uuid.UUID) int {
	t.Helper()
	return env.count(t,
		"SELECT count(*) FROM ledger_entries WHERE return_id = $1 AND kind = 'CREDIT_ISSUED'", returnID)
}

func (env returnEnv) returnedUnitCount(t *testing.T, orderID uuid.UUID) int {
	t.Helper()
	return env.count(t, `SELECT count(*) FROM product_units pu
		  JOIN order_item_units oiu ON oiu.product_unit_id = pu.id
		  JOIN order_items oi       ON oi.id = oiu.order_item_id
		 WHERE oi.order_id = $1 AND pu.returned_at IS NOT NULL`, orderID)
}

func (env returnEnv) orderStatus(t *testing.T, orderID uuid.UUID) string {
	t.Helper()
	var status string
	if err := env.pool.QueryRow(context.Background(), "SELECT status FROM orders WHERE id=$1", orderID).Scan(&status); err != nil {
		t.Fatalf("reading order status: %v", err)
	}
	return status
}

func (env returnEnv) auditCount(t *testing.T, action string, entityID uuid.UUID) int {
	t.Helper()
	return env.count(t,
		"SELECT count(*) FROM audit_logs WHERE action = $1 AND entity_type = 'order_return' AND entity_id = $2",
		action, entityID)
}

// ---------------------------------------------------------------------------
// 1. THE CONCURRENCY TEST. Forty simultaneous collections of ONE return.
//
// FORTY, NOT EIGHT, and that number is load-bearing: internal/ledger's own
// TestCaptureUPIPaymentIsSafeUnderConcurrentDelivery passed by ACCIDENT at 8 goroutines on a fast
// local Postgres — the race simply never fired — and only turned red once it was strengthened to
// 40. A return's collect step writes money exactly once, so the same standard applies.
//
// FAILS against a collect that does not serialise on the order row, or that guards double
// collection in Go instead of with `WHERE returned_at IS NULL`: several goroutines would pass the
// status read before any committed, and the assertions below would see more than one
// CREDIT_ISSUED (real money, twice) or more than one returned_at stamp.
// ---------------------------------------------------------------------------
func TestCollectReturnIsSafeUnderConcurrentCollections(t *testing.T) {
	env := newReturnEnv(t)
	ctx := context.Background()
	approved, orderID, _, _, _ := env.seedApprovedReturn(t, 1)

	const concurrentCollections = 40
	collectErrors := make([]error, concurrentCollections)

	// A starting gate: every goroutine blocks until the main goroutine releases them together, so
	// the collections genuinely overlap rather than running in launch order.
	var startingLine sync.WaitGroup
	startingLine.Add(1)
	var collections sync.WaitGroup
	for index := range collectErrors {
		collections.Add(1)
		go func(index int) {
			defer collections.Done()
			startingLine.Wait()
			_, collectErrors[index] = env.service.Collect(ctx, returns.CollectInput{ReturnID: approved.ID})
		}(index)
	}
	startingLine.Done()
	collections.Wait()

	var succeeded, alreadyReturned int
	for index, collectErr := range collectErrors {
		switch {
		case collectErr == nil:
			succeeded++
		case errors.Is(collectErr, returns.ErrAlreadyReturned):
			alreadyReturned++
		default:
			t.Errorf("concurrent collection %d returned an unexpected error: %v", index, collectErr)
		}
	}
	if succeeded != 1 {
		t.Errorf("successful collections = %d, want exactly 1", succeeded)
	}
	if alreadyReturned != concurrentCollections-1 {
		t.Errorf("ErrAlreadyReturned collections = %d, want exactly %d",
			alreadyReturned, concurrentCollections-1)
	}

	if got := env.returnCreditCount(t, approved.ID); got != 1 {
		t.Errorf("CREDIT_ISSUED rows for the return after %d concurrent collections = %d, want exactly 1 — this is real money",
			concurrentCollections, got)
	}
	if got := env.returnedUnitCount(t, orderID); got != 1 {
		t.Errorf("units stamped returned_at = %d, want exactly 1", got)
	}
	if got := env.auditCount(t, "RETURN_COLLECT", approved.ID); got != 1 {
		t.Errorf("RETURN_COLLECT audit rows = %d, want exactly 1", got)
	}
	if got := env.orderStatus(t, orderID); got != "REFUNDED" {
		t.Errorf("order status after collection = %q, want REFUNDED", got)
	}
}

// ---------------------------------------------------------------------------
// 2. A return and a concurrent CLAIM must never end up sharing a unit, and must not deadlock.
//
// Both transactions take `SELECT ... FOR UPDATE` on an orders row as their FIRST statement
// (internal/catalog.ClaimUnits' LockOrderForClaim; this package's LockOrderForReturn), and this
// package always takes orders BEFORE order_returns. A future edit that reverses that order, or
// that takes the return-row lock first, shows up here as SQLSTATE 40P01 surfacing through one of
// the goroutines — which the "unexpected error" assertions below catch.
//
// The stronger property is the one the assertions end on: the returned serial is never among the
// serials the concurrent buyers claim, because a returned unit never re-enters the claim pool at
// all (its sold_at is left set — see 00039's header).
// ---------------------------------------------------------------------------
func TestReturnAndConcurrentClaimNeverShareAUnit(t *testing.T) {
	env := newReturnEnv(t)
	ctx := context.Background()

	const competingBuyers = 5
	// One unit for the returning buyer, one each for the buyers racing alongside them.
	productModelID := env.seedSellableModel(t, 1+competingBuyers)
	returningOrderID, returningCustomerID := env.seedPaidOrder(t, productModelID, 1)
	claimed := env.claimOrder(t, returningOrderID, returningCustomerID, productModelID, 1)
	returnedUnitID := claimed.Units[0].ProductUnitID

	opened, err := env.service.Open(ctx, returns.OpenInput{
		OrderID: returningOrderID, ReasonCode: returns.ReasonWrongItem, OpenedByUserID: env.adminID,
	})
	if err != nil {
		t.Fatalf("Open: %v", err)
	}
	if _, err := env.service.Approve(ctx, opened.ID, env.adminID); err != nil {
		t.Fatalf("Approve: %v", err)
	}

	type buyer struct{ orderID, customerID uuid.UUID }
	buyers := make([]buyer, competingBuyers)
	for index := range buyers {
		orderID, customerID := env.seedPaidOrder(t, productModelID, 1)
		buyers[index] = buyer{orderID: orderID, customerID: customerID}
	}

	claimResults := make([]catalog.ClaimResult, competingBuyers)
	claimErrors := make([]error, competingBuyers)
	var collectErr error

	var startingLine sync.WaitGroup
	startingLine.Add(1)
	var participants sync.WaitGroup
	participants.Add(1)
	go func() {
		defer participants.Done()
		startingLine.Wait()
		_, collectErr = env.service.Collect(ctx, returns.CollectInput{ReturnID: opened.ID})
	}()
	for index := range buyers {
		participants.Add(1)
		go func(index int) {
			defer participants.Done()
			startingLine.Wait()
			claimResults[index], claimErrors[index] = env.catalogSvc.ClaimUnits(ctx, catalog.ClaimInput{
				OrderID: buyers[index].orderID, CustomerID: buyers[index].customerID,
				Lines: []catalog.ClaimLine{{ProductModelID: productModelID, Quantity: 1}},
			})
		}(index)
	}
	startingLine.Done()
	participants.Wait()

	if collectErr != nil {
		t.Fatalf("collecting the return alongside %d concurrent claims failed (a deadlock surfaces here as SQLSTATE 40P01): %v",
			competingBuyers, collectErr)
	}
	for index, err := range claimErrors {
		if err != nil {
			t.Fatalf("concurrent claim %d failed alongside the return (a deadlock surfaces here as SQLSTATE 40P01): %v", index, err)
		}
	}

	for index, result := range claimResults {
		for _, unit := range result.Units {
			if unit.ProductUnitID == returnedUnitID {
				t.Fatalf("buyer %d was sold the very unit being returned (%s) — a returned serial must never re-enter the claim pool",
					index, returnedUnitID)
			}
		}
	}
	if got := env.count(t, "SELECT count(*) FROM product_units WHERE id=$1 AND returned_at IS NOT NULL", returnedUnitID); got != 1 {
		t.Errorf("the returned unit's returned_at stamp = %d rows, want 1", got)
	}
	if got := env.count(t,
		"SELECT count(*) FROM product_units WHERE id=$1 AND owner_user_id=$2 AND sold_at IS NOT NULL AND warranty_expires_at IS NOT NULL",
		returnedUnitID, returningCustomerID); got != 1 {
		t.Errorf("the returned unit no longer records its original sale — sold_at, owner_user_id and warranty_expires_at must ALL survive a return (design §2, §3)")
	}
}

// ---------------------------------------------------------------------------
// 3. REPLAY. The collect step is destined to be driven by the pickup booking's `booking.completed`
// event, and internal/outbox delivery is at-least-once, so a redelivery must credit exactly once.
// Five sequential collections stand in for five deliveries of that event.
//
// FAILS against a collect with no guard at all (five credits, five refunds recorded, five audit
// rows) and against one whose only guard is a Go status read outside the transaction.
// ---------------------------------------------------------------------------
func TestRedeliveredReturnEventCreditsOnce(t *testing.T) {
	env := newReturnEnv(t)
	ctx := context.Background()
	approved, orderID, _, _, _ := env.seedApprovedReturn(t, 1)

	const redeliveries = 5
	for attempt := range redeliveries {
		_, err := env.service.Collect(ctx, returns.CollectInput{ReturnID: approved.ID})
		if attempt == 0 {
			if err != nil {
				t.Fatalf("first collection: %v", err)
			}
			continue
		}
		if !errors.Is(err, returns.ErrAlreadyReturned) {
			t.Fatalf("redelivery %d error = %v, want ErrAlreadyReturned", attempt, err)
		}
	}

	if got := env.returnCreditCount(t, approved.ID); got != 1 {
		t.Errorf("CREDIT_ISSUED rows after %d redeliveries = %d, want exactly 1", redeliveries, got)
	}
	if got := env.auditCount(t, "RETURN_COLLECT", approved.ID); got != 1 {
		t.Errorf("RETURN_COLLECT audit rows after %d redeliveries = %d, want exactly 1", redeliveries, got)
	}
	if got := env.returnedUnitCount(t, orderID); got != 1 {
		t.Errorf("units stamped returned_at after %d redeliveries = %d, want exactly 1", redeliveries, got)
	}
}

// ---------------------------------------------------------------------------
// 4. THE TRAP, PINNED. internal/ledger.CreditExistsForOrder is `WHERE order_id = $1 AND kind =
// 'CREDIT_ISSUED'` — ORDER-grained — and it is the idempotency guard BOTH IssueFailureCredit and
// RecordOutOfStockRefund already use. The obvious way to write a return credit is to reuse it,
// and on an order that already carries a goodwill or out-of-stock credit that guard reports
// "already credited" and the return credit is SILENTLY SKIPPED: the appliance goes back, the
// order flips to REFUNDED, and the customer is never credited for it.
//
// This is not a concurrency edge. It bites at ONE return on ONE order that once had a goodwill
// credit, deterministically. Against the naive implementation this test sees ONE CREDIT_ISSUED
// row (the goodwill one) instead of two, and zero rows carrying the return id.
// ---------------------------------------------------------------------------
func TestReturnCreditIsNotSkippedWhenTheOrderAlreadyHasAGoodwillCredit(t *testing.T) {
	env := newReturnEnv(t)
	ctx := context.Background()
	approved, orderID, customerID, _, _ := env.seedApprovedReturn(t, 1)

	// The goodwill credit internal/ledger.IssueFailureCredit writes, in exactly its shape: a
	// CREDIT_ISSUED against the ORDER, with no return id.
	goodwill := money.MustFromRupees("200")
	env.exec(t, `INSERT INTO ledger_entries (kind, amount_paise, order_id, customer_id, memo)
		VALUES ('CREDIT_ISSUED', $1, $2, $3, 'goodwill credit — we could not find a technician')`,
		goodwill.Paise(), orderID, customerID)

	if _, err := env.service.Collect(ctx, returns.CollectInput{ReturnID: approved.ID}); err != nil {
		t.Fatalf("Collect on an order that already carries a goodwill credit: %v", err)
	}

	totalCredits := env.count(t,
		"SELECT count(*) FROM ledger_entries WHERE order_id=$1 AND kind='CREDIT_ISSUED'", orderID)
	if totalCredits != 2 {
		t.Errorf("CREDIT_ISSUED rows for the order = %d, want 2 (the goodwill credit AND the return credit) — "+
			"an order-grained existence guard silently swallows the return credit", totalCredits)
	}
	if got := env.returnCreditCount(t, approved.ID); got != 1 {
		t.Fatalf("CREDIT_ISSUED rows carrying the return id = %d, want exactly 1 — the customer was never credited for the appliance they gave back", got)
	}

	var creditedPaise int64
	if err := env.pool.QueryRow(ctx,
		"SELECT amount_paise FROM ledger_entries WHERE return_id=$1 AND kind='CREDIT_ISSUED'", approved.ID).
		Scan(&creditedPaise); err != nil {
		t.Fatalf("reading the return credit: %v", err)
	}
	if want := listPrice.Paise(); creditedPaise != want {
		t.Errorf("return credit = %d paise, want %d (the order total, in full — design §6)", creditedPaise, want)
	}
}

// ---------------------------------------------------------------------------
// 5. ONE TRANSACTION, PROVEN. The stamp, the credit and orders.status must land together or not
// at all — the two half-outcomes are both unrecoverable in opposite directions (see Collect's own
// doc). A trigger makes the ledger insert fail mid-transaction; everything before it must unwind.
//
// FAILS against an implementation that runs the stamp and the credit in separate transactions (or
// that calls a ledger method opening its OWN storage.InTx, which is what every other write in
// internal/ledger does): the unit would be stamped returned_at with no credit on the books, so the
// customer has lost both the appliance and the money, and the append-only ledger cannot be
// rewound to fix it.
//
// The transition it exercises is COLLECT, since that is where the design's States table puts both
// the ledger insert and the returned_at stamp — Approve moves nothing at all.
// ---------------------------------------------------------------------------
func TestCollectReturnRollsBackStockWhenTheLedgerInsertFails(t *testing.T) {
	env := newReturnEnv(t)
	ctx := context.Background()
	approved, orderID, _, _, _ := env.seedApprovedReturn(t, 1)

	env.exec(t, `CREATE FUNCTION test_refuse_return_credit() RETURNS trigger AS $$
		BEGIN RAISE EXCEPTION 'return credit refused by test'; END $$ LANGUAGE plpgsql`)
	env.exec(t, `CREATE TRIGGER test_refuse_return_credit
		BEFORE INSERT ON ledger_entries FOR EACH ROW
		WHEN (NEW.return_id IS NOT NULL)
		EXECUTE FUNCTION test_refuse_return_credit()`)

	if _, err := env.service.Collect(ctx, returns.CollectInput{ReturnID: approved.ID}); err == nil {
		t.Fatal("Collect succeeded even though the ledger insert was refused")
	}

	if got := env.returnedUnitCount(t, orderID); got != 0 {
		t.Errorf("units stamped returned_at after a failed ledger insert = %d, want 0 — the stamp must roll back with the credit", got)
	}
	if got := env.orderStatus(t, orderID); got != "PAID" {
		t.Errorf("order status after a failed ledger insert = %q, want PAID (unchanged)", got)
	}
	current, err := env.service.Get(ctx, approved.ID)
	if err != nil {
		t.Fatalf("Get: %v", err)
	}
	if current.Status != returns.StatusApproved {
		t.Errorf("return status after a failed ledger insert = %q, want APPROVED (unchanged)", current.Status)
	}
	if got := env.returnCreditCount(t, approved.ID); got != 0 {
		t.Errorf("CREDIT_ISSUED rows after a failed ledger insert = %d, want 0", got)
	}
	if got := env.auditCount(t, "RETURN_COLLECT", approved.ID); got != 0 {
		t.Errorf("RETURN_COLLECT audit rows after a failed ledger insert = %d, want 0 — the trail must not claim a collection that did not happen", got)
	}
}

// ---------------------------------------------------------------------------
// 6. One Razorpay refund id closes exactly one return. Pasting the id of a refund already recorded
// against another return is the ops-side typo that would otherwise put two refunds on the books
// for ONE movement of money — and since there is no automated refund and no refund webhook
// (design §4), the pasted reference is the only evidence that money moved at all.
//
// FAILS against an implementation with no unique index behind it, or one that does not translate
// the resulting 23505 — the caller would get a raw database error instead of the 409 the operator
// needs to see.
// ---------------------------------------------------------------------------
func TestRecordManualRefundRejectsADuplicateProviderReference(t *testing.T) {
	env := newReturnEnv(t)
	ctx := context.Background()

	collectReturn := func() returns.Return {
		approved, _, _, _, _ := env.seedApprovedReturn(t, 1)
		collected, err := env.service.Collect(ctx, returns.CollectInput{ReturnID: approved.ID})
		if err != nil {
			t.Fatalf("Collect: %v", err)
		}
		return collected
	}
	first := collectReturn()
	second := collectReturn()

	const providerReference = "rfnd_QxAbC123456789"
	refunded, err := env.service.RecordManualRefund(ctx, first.ID, env.adminID, providerReference)
	if err != nil {
		t.Fatalf("RecordManualRefund: %v", err)
	}
	if refunded.Status != returns.StatusRefunded {
		t.Errorf("status after recording the refund = %q, want REFUNDED", refunded.Status)
	}
	if refunded.RefundPaidAt == nil {
		t.Error("refund_paid_at is nil after recording a refund — the evidence pair must move together")
	}

	_, err = env.service.RecordManualRefund(ctx, second.ID, env.adminID, providerReference)
	if !errors.Is(err, returns.ErrDuplicateProviderReference) {
		t.Fatalf("recording the SAME provider reference against a second return = %v, want ErrDuplicateProviderReference", err)
	}

	stillCollected, err := env.service.Get(ctx, second.ID)
	if err != nil {
		t.Fatalf("Get: %v", err)
	}
	if stillCollected.Status != returns.StatusCollected {
		t.Errorf("second return status after the refused duplicate = %q, want COLLECTED (untouched)", stillCollected.Status)
	}
	if stillCollected.RefundProviderReference != "" {
		t.Errorf("second return kept the duplicate reference %q — the whole transaction must roll back", stillCollected.RefundProviderReference)
	}
}

// ---------------------------------------------------------------------------
// 7. THE POISON PILL, PINNED. The older appliance-store spec said a returned unit is "released
// back to stock — sold_at and owner_user_id cleared, warranty voided". Implemented literally that
// is an outage, not merely an over-optimistic condition claim:
//
//   - ClaimUnsoldProductUnits orders by created_at over the partial index on `sold_at IS NULL`
//     (00036), so a released unit — one of the OLDEST rows of its model — is claimed BEFORE every
//     carton in the warehouse. The default path, not an edge case.
//   - order_item_units_unit_unique UNIQUE (product_unit_id) (00034) then refuses to link that
//     serial to a SECOND order line, and internal/catalog/fulfilment.go wraps that failure as a
//     generic error rather than ErrOutOfStock — so the claim rolls back down a path that never
//     reaches internal/ledger.RecordOutOfStockRefund.
//
// Net effect: the next buyer of that model has their payment captured and their claim fail, with
// no refund path, forever. This test is what makes that unimplementable by accident. Against the
// released-unit implementation, the first claim below returns a link error instead of
// ErrOutOfStock, and the second hands buyer C the very serial buyer A gave back.
// ---------------------------------------------------------------------------
func TestReturnedUnitIsNotClaimedByTheNextBuyer(t *testing.T) {
	env := newReturnEnv(t)
	ctx := context.Background()

	// Exactly one unit in existence, so any claim that succeeds after the return can only have
	// taken the returned one.
	approved, _, _, productModelID, claimed := env.seedApprovedReturn(t, 1)
	returnedUnitID := claimed.Units[0].ProductUnitID
	returnedSerial := claimed.Units[0].SerialNumber

	if _, err := env.service.Collect(ctx, returns.CollectInput{ReturnID: approved.ID}); err != nil {
		t.Fatalf("Collect: %v", err)
	}

	nextOrderID, nextCustomerID := env.seedPaidOrder(t, productModelID, 1)
	_, err := env.catalogSvc.ClaimUnits(ctx, catalog.ClaimInput{
		OrderID: nextOrderID, CustomerID: nextCustomerID,
		Lines: []catalog.ClaimLine{{ProductModelID: productModelID, Quantity: 1}},
	})
	if !errors.Is(err, catalog.ErrOutOfStock) {
		t.Fatalf("the next buyer's claim with only a RETURNED unit in existence = %v, want ErrOutOfStock — "+
			"a returned appliance is dead inventory (design §2), never sellable stock", err)
	}
	if got := env.count(t, "SELECT count(*) FROM order_item_units WHERE product_unit_id=$1", returnedUnitID); got != 1 {
		t.Errorf("order_item_units rows for the returned serial = %d, want exactly 1 (the ORIGINAL sale, still recorded)", got)
	}

	// Real replacement stock arrives, and the next buyer gets THAT serial — proving the refusal
	// above was "this specific unit is out of the pool", not "this model can never sell again".
	env.receiveStock(t, productModelID, 1)
	result, err := env.catalogSvc.ClaimUnits(ctx, catalog.ClaimInput{
		OrderID: nextOrderID, CustomerID: nextCustomerID,
		Lines: []catalog.ClaimLine{{ProductModelID: productModelID, Quantity: 1}},
	})
	if err != nil {
		t.Fatalf("claiming genuinely fresh stock after a return: %v", err)
	}
	if len(result.Units) != 1 {
		t.Fatalf("claimed units = %d, want 1", len(result.Units))
	}
	if result.Units[0].ProductUnitID == returnedUnitID {
		t.Fatalf("the next buyer was sold the RETURNED serial %s", returnedSerial)
	}
	if result.Units[0].SerialNumber == returnedSerial {
		t.Fatalf("the next buyer was sold a unit carrying the returned serial number %s", returnedSerial)
	}
}

// ---------------------------------------------------------------------------
// The state machine's refusals, and the one-live-return-per-order guarantee. Not one of the
// design's numbered eight, but each of these is a rule the numbered tests silently assume.
// ---------------------------------------------------------------------------
func TestReturnStateMachineRefusesIllegalMoves(t *testing.T) {
	env := newReturnEnv(t)
	ctx := context.Background()

	productModelID := env.seedSellableModel(t, 2)
	orderID, customerID := env.seedPaidOrder(t, productModelID, 1)
	env.claimOrder(t, orderID, customerID, productModelID, 1)

	opened, err := env.service.Open(ctx, returns.OpenInput{
		OrderID: orderID, ReasonCode: returns.ReasonChangedMind, OpenedByUserID: env.adminID,
	})
	if err != nil {
		t.Fatalf("Open: %v", err)
	}
	if opened.RefundAmount != listPrice {
		t.Errorf("captured refund amount = %s, want the order total %s", opened.RefundAmount, listPrice)
	}

	// order_returns_one_open_per_order: a second LIVE return for the same order is structurally
	// impossible, so one order can never be refunded twice.
	if _, err := env.service.Open(ctx, returns.OpenInput{
		OrderID: orderID, ReasonCode: returns.ReasonDefective, OpenedByUserID: env.adminID,
	}); !errors.Is(err, returns.ErrReturnAlreadyOpen) {
		t.Errorf("opening a second live return = %v, want ErrReturnAlreadyOpen", err)
	}

	// Collect refuses a return that was never approved — money must never move before ops decides.
	if _, err := env.service.Collect(ctx, returns.CollectInput{ReturnID: opened.ID}); !errors.Is(err, returns.ErrInvalidTransition) {
		t.Errorf("collecting a REQUESTED return = %v, want ErrInvalidTransition", err)
	}
	// And RecordManualRefund refuses one that was never collected — money must never be recorded
	// as returned before the appliance was.
	if _, err := env.service.RecordManualRefund(ctx, opened.ID, env.adminID, "rfnd_never"); !errors.Is(err, returns.ErrInvalidTransition) {
		t.Errorf("recording a refund on a REQUESTED return = %v, want ErrInvalidTransition", err)
	}

	if _, err := env.service.Reject(ctx, opened.ID, env.adminID, "outside the window and undamaged"); err != nil {
		t.Fatalf("Reject: %v", err)
	}
	if _, err := env.service.Approve(ctx, opened.ID, env.adminID); !errors.Is(err, returns.ErrInvalidTransition) {
		t.Errorf("approving a REJECTED return = %v, want ErrInvalidTransition", err)
	}

	// A REJECTED return drops out of order_returns_one_open_per_order, so a better-founded return
	// can still be opened afterwards — a rejection is a decision, not a life sentence.
	reopened, err := env.service.Open(ctx, returns.OpenInput{
		OrderID: orderID, ReasonCode: returns.ReasonDefective, OpenedByUserID: env.adminID,
	})
	if err != nil {
		t.Fatalf("reopening after a rejection: %v", err)
	}
	if _, err := env.service.Cancel(ctx, reopened.ID, env.adminID); err != nil {
		t.Fatalf("Cancel: %v", err)
	}

	// A SERVICE order has no appliance to hand back — a dissatisfied service customer is a refund
	// on the booking (internal/rescue's refund screen), not a return.
	serviceOrderID := uuid.New()
	serviceCustomerID := uuid.New()
	env.exec(t, "INSERT INTO users (id, phone, name, role) VALUES ($1, $2, 'SvcBuyer', 'CUSTOMER')",
		serviceCustomerID, "+9191"+serviceCustomerID.String()[:8])
	env.exec(t, "INSERT INTO orders (id, customer_id, total_paise, kind, status) VALUES ($1, $2, 59900, 'SERVICE', 'PAID')",
		serviceOrderID, serviceCustomerID)
	if _, err := env.service.Open(ctx, returns.OpenInput{
		OrderID: serviceOrderID, ReasonCode: returns.ReasonDefective, OpenedByUserID: env.adminID,
	}); !errors.Is(err, returns.ErrNotAProductOrder) {
		t.Errorf("opening a return on a SERVICE order = %v, want ErrNotAProductOrder", err)
	}

	// An unknown order id is a 404, not a crash on the order lock.
	if _, err := env.service.Open(ctx, returns.OpenInput{
		OrderID: uuid.New(), ReasonCode: returns.ReasonDefective, OpenedByUserID: env.adminID,
	}); !errors.Is(err, returns.ErrOrderNotFound) {
		t.Errorf("opening a return on an unknown order = %v, want ErrOrderNotFound", err)
	}

	// A reason code Go does not know about never reaches the database.
	if _, err := env.service.Open(ctx, returns.OpenInput{
		OrderID: orderID, ReasonCode: returns.ReasonCode("BUYERS_REMORSE"), OpenedByUserID: env.adminID,
	}); !errors.Is(err, returns.ErrInvalidReasonCode) {
		t.Errorf("opening a return with an unknown reason code = %v, want ErrInvalidReasonCode", err)
	}

	// A return on an order that is not PAID has nothing to refund.
	unpaidOrderID, _ := env.seedPaidOrder(t, productModelID, 1)
	env.exec(t, "UPDATE orders SET status='PENDING' WHERE id=$1", unpaidOrderID)
	if _, err := env.service.Open(ctx, returns.OpenInput{
		OrderID: unpaidOrderID, ReasonCode: returns.ReasonDefective, OpenedByUserID: env.adminID,
	}); !errors.Is(err, returns.ErrOrderNotPaid) {
		t.Errorf("opening a return on an unpaid order = %v, want ErrOrderNotPaid", err)
	}

	if _, err := env.service.Get(ctx, uuid.New()); !errors.Is(err, returns.ErrReturnNotFound) {
		t.Errorf("Get on an unknown id = %v, want ErrReturnNotFound", err)
	}
	if _, err := env.service.Approve(ctx, uuid.New(), env.adminID); !errors.Is(err, returns.ErrReturnNotFound) {
		t.Errorf("Approve on an unknown id = %v, want ErrReturnNotFound", err)
	}
}

// ---------------------------------------------------------------------------
// THE `— → REQUESTED` REPLAY. The design's States table carries an Idempotency-Key on Open, and
// this is what that key has to buy: one operator intent opens ONE return however many times the
// request is retried.
//
// THE SEQUENCE IS CHOSEN SO THE INDEX CANNOT TAKE THE CREDIT. order_returns_one_open_per_order is
// partial — `WHERE status NOT IN ('REJECTED','CANCELLED')` — so it only forbids two LIVE returns.
// Open, REJECT, then re-open under the same key and the index has nothing to say: the rejected row
// left the live set, and a naive Open writes a SECOND return for one intent. The middle assertion
// below is therefore the whole test; the first is only the easy case.
//
// FAILS against C4-1 as shipped, which had no key on OpenInput at all (it would not compile), and
// against any wiring that stores the receipt in its own transaction: a receipt committed after a
// rolled-back return names a row that does not exist, and Get turns that into ErrReturnNotFound on
// the retry that was supposed to be the safe one.
//
// The final leg — a DIFFERENT key opening a genuinely new return on the same order — is what proves
// the guard is the key and not some blanket refusal to reopen, and simultaneously proves the index
// really does let that through.
// ---------------------------------------------------------------------------
func TestOpenReturnReplaysOneIdempotencyKey(t *testing.T) {
	env := newReturnEnv(t)
	ctx := context.Background()

	productModelID := env.seedSellableModel(t, 1)
	orderID, customerID := env.seedPaidOrder(t, productModelID, 1)
	env.claimOrder(t, orderID, customerID, productModelID, 1)

	openUnder := func(idempotencyKey string) returns.Return {
		t.Helper()
		opened, err := env.service.Open(ctx, returns.OpenInput{
			OrderID: orderID, ReasonCode: returns.ReasonDefective,
			Notes: "will not spin", OpenedByUserID: env.adminID, IdempotencyKey: idempotencyKey,
		})
		if err != nil {
			t.Fatalf("Open under key %q: %v", idempotencyKey, err)
		}
		return opened
	}
	returnsForOrder := func() int {
		t.Helper()
		return env.count(t, "SELECT count(*) FROM order_returns WHERE order_id = $1", orderID)
	}
	replayRecords := func() int {
		t.Helper()
		return env.count(t, "SELECT count(*) FROM audit_logs WHERE entity_type = 'admin_action_key'")
	}

	const operatorKey = "ops-intent-4f1c9b"
	first := openUnder(operatorKey)

	// The easy case: an impatient retry while the first return is still live.
	replayed := openUnder(operatorKey)
	if replayed.ID != first.ID {
		t.Fatalf("replaying the key returned a DIFFERENT return (%s, not %s)", replayed.ID, first.ID)
	}
	if got := returnsForOrder(); got != 1 {
		t.Fatalf("order_returns rows after two Opens under one key = %d, want 1", got)
	}

	// The case only the replay record can catch: the first return is rejected, so it drops out of
	// order_returns_one_open_per_order entirely, and the retry arrives against an order with no
	// live return at all.
	if _, err := env.service.Reject(ctx, first.ID, env.adminID, "outside the window and undamaged"); err != nil {
		t.Fatalf("Reject: %v", err)
	}
	afterRejection := openUnder(operatorKey)
	if afterRejection.ID != first.ID {
		t.Fatalf("replaying the key after the return was REJECTED opened a second return (%s, not %s) — "+
			"order_returns_one_open_per_order is partial and cannot catch this; only the replay record can",
			afterRejection.ID, first.ID)
	}
	if afterRejection.Status != returns.StatusRejected {
		t.Errorf("the replayed return's status = %q, want REJECTED — a replay hands back the return as it "+
			"stands now, not a snapshot of how it was opened", afterRejection.Status)
	}
	if got := returnsForOrder(); got != 1 {
		t.Fatalf("order_returns rows after the post-rejection retry = %d, want 1 — one intent, one return", got)
	}
	if got := replayRecords(); got != 1 {
		t.Errorf("admin_action_key rows = %d, want exactly 1 — the receipt is written once, by the first Open", got)
	}

	// A genuinely new intent, under its own key, still opens a genuinely new return.
	second := openUnder("ops-intent-90ab2d")
	if second.ID == first.ID {
		t.Fatal("a DIFFERENT idempotency key replayed the first return — the receipt is keyed too coarsely")
	}
	if got := returnsForOrder(); got != 2 {
		t.Errorf("order_returns rows after a second, differently-keyed intent = %d, want 2", got)
	}
	if got := replayRecords(); got != 2 {
		t.Errorf("admin_action_key rows after two distinct keys = %d, want 2", got)
	}
}

// TestApproveRefusesAnOrderRefundedAfterTheReturnWasOpened pins why the PAID check is repeated at
// Approve rather than trusted from Open: internal/ledger.RecordOutOfStockRefund flips PAID →
// REFUNDED when a claim finds stock gone, and approving on top of that would credit one purchase
// twice.
func TestApproveRefusesAnOrderRefundedAfterTheReturnWasOpened(t *testing.T) {
	env := newReturnEnv(t)
	ctx := context.Background()

	productModelID := env.seedSellableModel(t, 1)
	orderID, customerID := env.seedPaidOrder(t, productModelID, 1)
	env.claimOrder(t, orderID, customerID, productModelID, 1)

	opened, err := env.service.Open(ctx, returns.OpenInput{
		OrderID: orderID, ReasonCode: returns.ReasonDamagedInTransit, OpenedByUserID: env.adminID,
	})
	if err != nil {
		t.Fatalf("Open: %v", err)
	}

	env.exec(t, "UPDATE orders SET status='REFUNDED' WHERE id=$1", orderID)
	if _, err := env.service.Approve(ctx, opened.ID, env.adminID); !errors.Is(err, returns.ErrOrderNotPaid) {
		t.Fatalf("approving a return on an order refunded in the meantime = %v, want ErrOrderNotPaid", err)
	}
}

// TestReturnEnumsRoundTrip is the Go half of the drift guard; internal/schema/drift_test.go pins
// the same two vocabularies against the order_returns CHECK constraints.
func TestReturnEnumsRoundTrip(t *testing.T) {
	for _, status := range returns.AllStatuses() {
		parsed, err := returns.ParseStatus(status.String())
		if err != nil || parsed != status {
			t.Errorf("ParseStatus(%q) = (%q, %v), want (%q, nil)", status, parsed, err, status)
		}
	}
	if _, err := returns.ParseStatus("SHIPPED_BACK"); err == nil {
		t.Error("ParseStatus accepted an unknown status")
	}
	for _, reason := range returns.AllReasonCodes() {
		parsed, err := returns.ParseReasonCode(reason.String())
		if err != nil || parsed != reason {
			t.Errorf("ParseReasonCode(%q) = (%q, %v), want (%q, nil)", reason, parsed, err, reason)
		}
	}
	if _, err := returns.ParseReasonCode("BUYERS_REMORSE"); err == nil {
		t.Error("ParseReasonCode accepted an unknown reason code")
	}
}
