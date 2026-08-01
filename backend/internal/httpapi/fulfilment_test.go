package httpapi_test

import (
	"bytes"
	"context"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/kokkondaBhanuteja/sethu-care/internal/address"
	"github.com/kokkondaBhanuteja/sethu-care/internal/alert"
	"github.com/kokkondaBhanuteja/sethu-care/internal/app"
	"github.com/kokkondaBhanuteja/sethu-care/internal/booking"
	"github.com/kokkondaBhanuteja/sethu-care/internal/catalog"
	"github.com/kokkondaBhanuteja/sethu-care/internal/dispatch"
	"github.com/kokkondaBhanuteja/sethu-care/internal/gateway"
	"github.com/kokkondaBhanuteja/sethu-care/internal/httpapi"
	"github.com/kokkondaBhanuteja/sethu-care/internal/identity"
	"github.com/kokkondaBhanuteja/sethu-care/internal/ledger"
	"github.com/kokkondaBhanuteja/sethu-care/internal/money"
	"github.com/kokkondaBhanuteja/sethu-care/internal/notifications"
	"github.com/kokkondaBhanuteja/sethu-care/internal/ops"
	"github.com/kokkondaBhanuteja/sethu-care/internal/order"
	"github.com/kokkondaBhanuteja/sethu-care/internal/outbox"
	"github.com/kokkondaBhanuteja/sethu-care/internal/razorpay"
	"github.com/kokkondaBhanuteja/sethu-care/internal/storage/storagetest"
	"github.com/kokkondaBhanuteja/sethu-care/internal/verification"
)

// Slice C3 — fulfilment, end to end: the razorpay webhook (already covered in isolation by
// razorpay_webhook_test.go) through the REAL outbox pipeline (internal/app.RegisterConsumers,
// exactly as cmd/api/main.go wires it) to a claimed appliance and an auto-created,
// MANUAL-assignment delivery booking. Every test below FAILS against the code as it stood before
// this slice: there was no order.paid/appliance.sold wiring to drive, catalog.ClaimUnits did not
// exist, and CreateInput had no ProductUnitID — none of this would compile, let alone pass.

// fulfilmentEnv wires the SAME consumer graph cmd/api/main.go builds (RegisterConsumers with
// Catalog/Order/Address/Booking, not just the httpapi-layer services newServer's testEnv holds),
// plus the raw webhook route, so a webhook delivery can be driven all the way through claim and
// auto-booking exactly as production does it.
type fulfilmentEnv struct {
	pool       *pgxpool.Pool
	catalog    *catalog.Catalog
	orders     *order.Service
	addresses  *address.Service
	bookings   *booking.Service
	ledger     *ledger.Service
	worker     *outbox.Worker
	webhookURL string
}

func newFulfilmentEnv(t *testing.T) *fulfilmentEnv {
	t.Helper()
	pool := storagetest.NewPool(t, migrationsDir)
	log := slog.New(slog.NewTextHandler(io.Discard, nil))

	catalogService := catalog.New(pool)
	orderService := order.NewService(pool, catalogService)
	addressService := address.New(pool)
	bookingService := booking.NewService(pool)
	ledgerService := ledger.NewService(pool)
	opsService := ops.New(pool, bookingService)

	dispatcher := outbox.NewDispatcher()
	app.RegisterConsumers(dispatcher, app.ConsumerDeps{
		Notifications: notifications.NewService(pool, notifications.NewLogSender(log), log),
		Ops:           opsService,
		Verification:  verification.NewService(pool),
		Ledger:        ledgerService,
		Identity:      identity.NewService(pool),
		Alert:         alert.NewService(pool),
		FailedCredit:  money.FromPaise(0),
		Logger:        log,
		Catalog:       catalogService,
		Order:         orderService,
		Address:       addressService,
		Booking:       bookingService,
	})
	worker := outbox.NewWorker(pool, dispatcher, outbox.WithLogger(log))

	razorpayClient := razorpay.New("test-key-id", "test-key-secret", webhookTestSecret)
	handler := httpapi.NewRazorpayWebhookHandler(razorpayClient, ledgerService, gateway.NewStore(pool), log)
	srv := httptest.NewServer(handler)
	t.Cleanup(srv.Close)

	return &fulfilmentEnv{
		pool: pool, catalog: catalogService, orders: orderService, addresses: addressService,
		bookings: bookingService, ledger: ledgerService, worker: worker, webhookURL: srv.URL,
	}
}

func (env *fulfilmentEnv) exec(t *testing.T, sql string, args ...any) {
	t.Helper()
	if _, err := env.pool.Exec(context.Background(), sql, args...); err != nil {
		t.Fatalf("seed exec: %v\n  %s", err, sql)
	}
}

// postWebhook posts a genuinely-signed payment_link.paid delivery, mirroring
// razorpay_webhook_test.go's own post()/sign()/webhookPayload() helpers exactly (same package,
// same shared webhookTestSecret).
func (env *fulfilmentEnv) postWebhook(t *testing.T, reference, providerRef, gatewayEventID string) int {
	t.Helper()
	body := webhookPayload(reference, providerRef)
	signature := sign(t, webhookTestSecret, body)
	request, err := http.NewRequest(http.MethodPost, env.webhookURL, bytes.NewReader(body))
	if err != nil {
		t.Fatalf("building webhook request: %v", err)
	}
	request.Header.Set("X-Razorpay-Signature", signature)
	request.Header.Set("X-Razorpay-Event-Id", gatewayEventID)
	resp, err := http.DefaultClient.Do(request)
	if err != nil {
		t.Fatalf("posting webhook: %v", err)
	}
	defer func() {
		if closeErr := resp.Body.Close(); closeErr != nil {
			t.Logf("closing webhook response body: %v", closeErr)
		}
	}()
	return resp.StatusCode
}

// drain runs Poll until a batch delivers nothing, exactly like outbox.Worker's own unexported
// drain() — reimplemented here because tests live outside the package. Capped so a genuine bug
// (an event that never resolves) fails the test instead of hanging it.
func (env *fulfilmentEnv) drain(t *testing.T) {
	t.Helper()
	ctx := context.Background()
	for round := 0; round < 10; round++ {
		delivered, err := env.worker.Poll(ctx)
		if err != nil {
			t.Fatalf("outbox poll: %v", err)
		}
		if delivered == 0 {
			return
		}
	}
	t.Fatalf("outbox did not drain within 10 polls — a handler is likely stuck retrying")
}

// seedApplianceOrder creates a sellable product model with unitCount stock, an installation
// service (the seed's own "appliance-installation" slug — MANUAL, matching db/seed.sql, seeded
// here directly since storagetest's fresh database runs migrations only, not db/seed.sql), a
// customer WITH a default address (unless withAddress is false — the C2 checkout-never-captured-
// an-address gap this consumer's fallback covers), and a PRODUCT order+item paid for `quantity`
// units — everything short of the webhook delivery itself.
func (env *fulfilmentEnv) seedApplianceOrder(t *testing.T, unitCount int, quantity int32, withAddress bool) (orderID, productModelID, customerID uuid.UUID, reference string, amountPaise int64) {
	t.Helper()
	ctx := context.Background()

	categoryID := uuid.New()
	env.exec(t, "INSERT INTO categories (id, name, slug) VALUES ($1, 'Appliances', $2)", categoryID, "appliances-"+categoryID.String()[:8])
	adminID := uuid.New()
	env.exec(t, "INSERT INTO users (id, phone, name, role) VALUES ($1, $2, 'Admin', 'ADMIN')", adminID, "+9199"+adminID.String()[:8])

	model, err := env.catalog.CreateProductModel(ctx, catalog.NewProductModel{
		CategoryID: categoryID, Brand: "Whirlpool", Model: "WM-" + uuid.NewString()[:8],
		WarrantyMonths: 12, ListPrice: money.MustFromRupees("15999"), Description: "d", ActorID: adminID,
	})
	if err != nil {
		t.Fatalf("CreateProductModel: %v", err)
	}
	if _, err := env.catalog.AddProductImage(ctx, model.ID, "sethu-care/products/fulfil/1", adminID); err != nil {
		t.Fatalf("AddProductImage: %v", err)
	}
	if unitCount > 0 {
		serials := make([]string, unitCount)
		for index := range serials {
			serials[index] = "SN-" + uuid.NewString()[:10]
		}
		if _, err := env.catalog.ReceiveStock(ctx, model.ID, serials, adminID); err != nil {
			t.Fatalf("ReceiveStock: %v", err)
		}
	}
	productModelID = model.ID

	// The installation service the delivery-and-install booking resolves by slug
	// (applianceInstallationServiceSlug in internal/app/consumers.go).
	installCategoryID, installServiceID, installVariantID := uuid.New(), uuid.New(), uuid.New()
	env.exec(t, "INSERT INTO categories (id, name, slug) VALUES ($1, 'Installation', $2)", installCategoryID, "installation-"+installCategoryID.String()[:8])
	env.exec(t, "INSERT INTO services (id, category_id, name, slug, assignment_mode) VALUES ($1, $2, 'Appliance Installation', 'appliance-installation', 'MANUAL')",
		installServiceID, installCategoryID)
	env.exec(t, "INSERT INTO service_variants (id, service_id, name, base_price_paise) VALUES ($1, $2, 'Standard Installation', 69900)",
		installVariantID, installServiceID)

	customerID = uuid.New()
	env.exec(t, "INSERT INTO users (id, phone, name, role) VALUES ($1, $2, 'C', 'CUSTOMER')", customerID, "+9190"+customerID.String()[:8])
	if withAddress {
		if _, err := env.addresses.Create(ctx, address.NewAddress{
			UserID: customerID, Label: "Home", Line1: "1 Rd", City: "Bengaluru", Pincode: "560001",
			Lat: 12.97, Lng: 77.59,
		}); err != nil {
			t.Fatalf("seeding customer address: %v", err)
		}
	}

	orderID = uuid.New()
	unitPricePaise := int64(1599900)
	amountPaise = unitPricePaise * int64(quantity)
	env.exec(t, "INSERT INTO orders (id, customer_id, total_paise, kind, status) VALUES ($1, $2, $3, 'PRODUCT', 'PENDING')", orderID, customerID, amountPaise)
	env.exec(t, "INSERT INTO order_items (order_id, product_model_id, quantity, unit_price_paise, line_total_paise) VALUES ($1, $2, $3, $4, $5)",
		orderID, productModelID, quantity, unitPricePaise, amountPaise)
	reference = "SP" + orderID.String()
	env.exec(t, "INSERT INTO payments (booking_id, order_id, amount_paise, reference) VALUES (NULL, $1, $2, $3)", orderID, amountPaise, reference)

	return orderID, productModelID, customerID, reference, amountPaise
}

// ---------------------------------------------------------------------------
// 1. THE HAPPY PATH, end to end: webhook -> CaptureUPIPayment -> order.paid -> ClaimUnits
// (stamps owner/sold_at/warranty) -> appliance.sold -> auto-created delivery booking, MANUAL,
// zero cost, product_unit_id set, and — proving the warranty chain actually closes — the SAME
// serial's warranty_expires_at is in the future and reachable from the booking. FAILS against
// the pre-C3 code: no order.paid/appliance.sold topics existed, ClaimUnits did not exist, and
// CreateInput had no ProductUnitID to stamp — none of this compiles without this slice.
// ---------------------------------------------------------------------------
func TestFulfilAutoCreatesDeliveryBookingAfterPaymentCaptured(t *testing.T) {
	env := newFulfilmentEnv(t)
	orderID, productModelID, customerID, reference, _ := env.seedApplianceOrder(t, 1, 1, true)

	before := time.Now()
	if code := env.postWebhook(t, reference, "pay_fulfil_1", "evt-fulfil-1"); code != http.StatusOK {
		t.Fatalf("webhook delivery = %d, want 200", code)
	}
	env.drain(t)

	// The order captured and is PAID.
	var orderStatus string
	if err := env.pool.QueryRow(context.Background(), "SELECT status FROM orders WHERE id=$1", orderID).Scan(&orderStatus); err != nil {
		t.Fatal(err)
	}
	if orderStatus != "PAID" {
		t.Fatalf("order status = %q, want PAID", orderStatus)
	}

	// Exactly one unit of this model was claimed, owned by the customer.
	var unitID uuid.UUID
	var ownerID uuid.UUID
	var warrantyExpiresAt time.Time
	if err := env.pool.QueryRow(context.Background(),
		"SELECT id, owner_user_id, warranty_expires_at FROM product_units WHERE product_model_id=$1 AND sold_at IS NOT NULL",
		productModelID).Scan(&unitID, &ownerID, &warrantyExpiresAt); err != nil {
		t.Fatalf("reading claimed unit: %v", err)
	}
	if ownerID != customerID {
		t.Errorf("owner_user_id = %s, want %s", ownerID, customerID)
	}
	wantWarranty := before.AddDate(0, 12, 0)
	if diff := warrantyExpiresAt.Sub(wantWarranty); diff < -time.Hour || diff > time.Hour {
		t.Errorf("warranty_expires_at = %v, want close to %v (12 months from claim)", warrantyExpiresAt, wantWarranty)
	}

	// The delivery-and-install booking exists, references THIS serial, costs nothing extra, and
	// is sitting in SEARCHING (MANUAL — see TestDeliveryBookingIsNotAutoDispatched) rather than
	// stuck in DRAFT waiting on a payment step that does not exist for it.
	var bookingState string
	var bookingProductUnitID uuid.UUID
	var quotedTotalPaise int64
	if err := env.pool.QueryRow(context.Background(),
		"SELECT state, product_unit_id, quoted_total_paise FROM bookings WHERE product_unit_id=$1", unitID).
		Scan(&bookingState, &bookingProductUnitID, &quotedTotalPaise); err != nil {
		t.Fatalf("reading auto-created delivery booking: %v", err)
	}
	if bookingState != "SEARCHING" {
		t.Errorf("delivery booking state = %q, want SEARCHING (CONFIRMED, then auto-search)", bookingState)
	}
	if quotedTotalPaise != 0 {
		t.Errorf("delivery booking quoted_total_paise = %d, want 0 (bundled into the appliance's price)", quotedTotalPaise)
	}

	// THE WARRANTY CHAIN: this serial, reached from the delivery booking's own product_unit_id,
	// reads as under warranty right now — the closed loop the design doc's exit criteria names.
	var stillUnderWarranty bool
	if err := env.pool.QueryRow(context.Background(),
		"SELECT warranty_expires_at > now() FROM product_units WHERE id=$1", bookingProductUnitID).
		Scan(&stillUnderWarranty); err != nil {
		t.Fatal(err)
	}
	if !stillUnderWarranty {
		t.Errorf("serial referenced by the delivery booking does not read as under warranty")
	}
}

// ---------------------------------------------------------------------------
// 2. A replayed webhook delivery — the exact scenario payment providers retry — must not claim a
// second appliance for one purchase. FAILS against a claim with no idempotency guard: a second,
// genuinely-processed delivery (a fresh gateway event id, so the inbox dedupe alone cannot save
// this test) would otherwise hand the customer two serials for one payment.
// ---------------------------------------------------------------------------
func TestWebhookReplayDoesNotClaimASecondApplianceUnit(t *testing.T) {
	env := newFulfilmentEnv(t)
	_, productModelID, _, reference, _ := env.seedApplianceOrder(t, 3, 1, true)

	if code := env.postWebhook(t, reference, "pay_replay_1", "evt-replay-1"); code != http.StatusOK {
		t.Fatalf("first delivery = %d, want 200", code)
	}
	env.drain(t)
	// A second, genuinely distinct gateway delivery id. CaptureUPIPayment's own top-of-function
	// "already captured" check makes this a no-op before order.paid is ever re-emitted — this
	// test proves that holds all the way through fulfilment, not just at the ledger row.
	if code := env.postWebhook(t, reference, "pay_replay_1", "evt-replay-2"); code != http.StatusOK {
		t.Fatalf("second delivery = %d, want 200", code)
	}
	env.drain(t)

	if got := countSoldUnitsForModel(t, env.pool, productModelID); got != 1 {
		t.Errorf("sold units after a replayed webhook = %d, want exactly 1", got)
	}
	var bookingCount int
	if err := env.pool.QueryRow(context.Background(),
		"SELECT count(*) FROM bookings b JOIN product_units pu ON pu.id = b.product_unit_id WHERE pu.product_model_id=$1",
		productModelID).Scan(&bookingCount); err != nil {
		t.Fatal(err)
	}
	if bookingCount != 1 {
		t.Errorf("delivery bookings after a replayed webhook = %d, want exactly 1", bookingCount)
	}
}

// ---------------------------------------------------------------------------
// 3. Stock ran out between checkout and payment: the customer paid for 2, only 1 survived. The
// claim fails loudly and ALL of it rolls back (not "1 claimed, 1 refunded") — the order lands
// REFUNDED with a CREDIT_ISSUED entry ops can see, and NO delivery booking is created for a unit
// that was never actually sold. FAILS against code with no out-of-stock path at all (the webhook
// would 500, or silently leave the order PAID with nothing to show for it — "the worst possible
// outcome" the design doc calls out by name).
// ---------------------------------------------------------------------------
func TestFulfilRefundsAndFlagsForOpsWhenStockRanOut(t *testing.T) {
	env := newFulfilmentEnv(t)
	orderID, productModelID, customerID, reference, amountPaise := env.seedApplianceOrder(t, 1, 2, true) // wants 2, only 1 in stock

	if code := env.postWebhook(t, reference, "pay_shortfall_1", "evt-shortfall-1"); code != http.StatusOK {
		t.Fatalf("webhook delivery = %d, want 200", code)
	}
	env.drain(t)

	var orderStatus string
	if err := env.pool.QueryRow(context.Background(), "SELECT status FROM orders WHERE id=$1", orderID).Scan(&orderStatus); err != nil {
		t.Fatal(err)
	}
	if orderStatus != "REFUNDED" {
		t.Fatalf("order status = %q, want REFUNDED", orderStatus)
	}

	var creditCount int
	var creditAmount int64
	if err := env.pool.QueryRow(context.Background(),
		"SELECT count(*), COALESCE(sum(amount_paise),0) FROM ledger_entries WHERE order_id=$1 AND kind='CREDIT_ISSUED' AND customer_id=$2",
		orderID, customerID).Scan(&creditCount, &creditAmount); err != nil {
		t.Fatal(err)
	}
	if creditCount != 1 {
		t.Fatalf("CREDIT_ISSUED entries = %d, want exactly 1", creditCount)
	}
	if creditAmount != amountPaise {
		t.Errorf("credited amount = %d, want %d (the full amount paid)", creditAmount, amountPaise)
	}

	// All-or-nothing: the one unit that DID exist was never claimed.
	if got := countSoldUnitsForModel(t, env.pool, productModelID); got != 0 {
		t.Errorf("sold units after a failed claim = %d, want 0 — nothing may be claimed when the order cannot be fully fulfilled", got)
	}

	var bookingCount int
	if err := env.pool.QueryRow(context.Background(), "SELECT count(*) FROM bookings WHERE customer_id=$1", customerID).Scan(&bookingCount); err != nil {
		t.Fatal(err)
	}
	if bookingCount != 0 {
		t.Errorf("delivery bookings after a failed claim = %d, want 0", bookingCount)
	}
}

// ---------------------------------------------------------------------------
// 4. The auto-created delivery booking must NEVER be auto-dispatched — ROADMAP.md:147: an admin
// assigns it deliberately. internal/dispatch has its own unit test for the query fix; this proves
// the SAME guarantee end to end, against the booking THIS slice's consumer actually produces (not
// a hand-seeded stand-in), with a technician who would otherwise be a perfect, eligible match.
// ---------------------------------------------------------------------------
func TestDeliveryBookingIsNotAutoDispatched(t *testing.T) {
	env := newFulfilmentEnv(t)
	_, productModelID, _, reference, _ := env.seedApplianceOrder(t, 1, 1, true)

	if code := env.postWebhook(t, reference, "pay_nodispatch_1", "evt-nodispatch-1"); code != http.StatusOK {
		t.Fatalf("webhook delivery = %d, want 200", code)
	}
	env.drain(t)

	var bookingID uuid.UUID
	if err := env.pool.QueryRow(context.Background(),
		"SELECT b.id FROM bookings b JOIN product_units pu ON pu.id = b.product_unit_id WHERE pu.product_model_id=$1",
		productModelID).Scan(&bookingID); err != nil {
		t.Fatalf("reading delivery booking: %v", err)
	}
	assertFulfilmentBookingState(t, env.pool, bookingID, "SEARCHING")

	// An eligible technician exists — round-the-clock shift, online, in the same city as the
	// customer's seeded address (Bengaluru).
	technicianID := uuid.New()
	env.exec(t, "INSERT INTO users (id, phone, name, role) VALUES ($1, $2, 'Tech', 'TECHNICIAN')", technicianID, "+9193"+technicianID.String()[:8])
	env.exec(t, `INSERT INTO technicians (user_id, city, is_online, shift_start_minute, shift_end_minute, max_concurrent_jobs)
		VALUES ($1, 'Bengaluru', true, 0, 1440, 1)`, technicianID)

	worker := dispatch.New(env.pool, env.bookings, dispatch.DefaultOptions(), nil)
	assigned, _, err := worker.Tick(context.Background())
	if err != nil {
		t.Fatalf("dispatch Tick: %v", err)
	}
	if assigned != 0 {
		t.Errorf("dispatch auto-assigned %d booking(s), want 0 — the delivery booking is MANUAL assignment", assigned)
	}
	assertFulfilmentBookingState(t, env.pool, bookingID, "SEARCHING")
}

func assertFulfilmentBookingState(t *testing.T, pool *pgxpool.Pool, bookingID uuid.UUID, want string) {
	t.Helper()
	var state string
	if err := pool.QueryRow(context.Background(), "SELECT state FROM bookings WHERE id=$1", bookingID).Scan(&state); err != nil {
		t.Fatal(err)
	}
	if state != want {
		t.Errorf("booking state = %s, want %s", state, want)
	}
}

func countSoldUnitsForModel(t *testing.T, pool *pgxpool.Pool, productModelID uuid.UUID) int {
	t.Helper()
	var count int
	if err := pool.QueryRow(context.Background(),
		"SELECT count(*) FROM product_units WHERE product_model_id=$1 AND sold_at IS NOT NULL", productModelID).Scan(&count); err != nil {
		t.Fatal(err)
	}
	return count
}
