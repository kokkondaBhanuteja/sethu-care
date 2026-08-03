package httpapi_test

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/kokkondaBhanuteja/sethu-care/internal/gateway"
	"github.com/kokkondaBhanuteja/sethu-care/internal/httpapi"
	"github.com/kokkondaBhanuteja/sethu-care/internal/ledger"
	"github.com/kokkondaBhanuteja/sethu-care/internal/razorpay"
	"github.com/kokkondaBhanuteja/sethu-care/internal/storage/storagetest"
)

// webhookTestSecret is the shared HMAC secret both the client under test and this file's own
// signing helper use — standing in for the value both SETHU-CARE and Razorpay would agree on
// out of band.
const webhookTestSecret = "whsec-test-secret-not-real"

// webhookEnv wires the RAW webhook route exactly as cmd/api/main.go does (razorpay client,
// ledger, the gateway inbox) — deliberately NOT going through newServer/RegisterAll, since the
// webhook is intentionally excluded from the huma API (razorpay_webhook.go's own doc).
type webhookEnv struct {
	pool *pgxpool.Pool
	srv  *httptest.Server
}

func newWebhookServer(t *testing.T) *webhookEnv {
	t.Helper()
	pool := storagetest.NewPool(t, migrationsDir)
	razorpayClient := razorpay.New("test-key-id", "test-key-secret", webhookTestSecret)
	log := slog.New(slog.NewTextHandler(io.Discard, nil))
	handler := httpapi.NewRazorpayWebhookHandler(razorpayClient, ledger.NewService(pool), gateway.NewStore(pool), log)
	srv := httptest.NewServer(handler)
	t.Cleanup(srv.Close)
	return &webhookEnv{pool: pool, srv: srv}
}

// sign reproduces razorpay.Client.VerifyWebhook's exact algorithm (HMAC-SHA256 of the raw body,
// hex-encoded) against the SAME secret the server holds — this is what a genuine Razorpay
// delivery would carry, not a stand-in.
func sign(t *testing.T, secret string, body []byte) string {
	t.Helper()
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write(body)
	return hex.EncodeToString(mac.Sum(nil))
}

func (env *webhookEnv) post(t *testing.T, body []byte, signature, eventID string) int {
	t.Helper()
	request, err := http.NewRequest(http.MethodPost, env.srv.URL, bytes.NewReader(body))
	if err != nil {
		t.Fatalf("building webhook request: %v", err)
	}
	request.Header.Set("X-Razorpay-Signature", signature)
	if eventID != "" {
		request.Header.Set("X-Razorpay-Event-Id", eventID)
	}
	resp, err := env.srv.Client().Do(request)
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

func (env *webhookEnv) exec(t *testing.T, sql string, args ...any) {
	t.Helper()
	if _, err := env.pool.Exec(context.Background(), sql, args...); err != nil {
		t.Fatalf("seed exec: %v\n  %s", err, sql)
	}
}

func webhookPayload(reference, providerRef string) []byte {
	return []byte(fmt.Sprintf(`{
		"event": "payment_link.paid",
		"payload": {
			"payment_link": {"entity": {"reference_id": %q}},
			"payment":      {"entity": {"id": %q}}
		}
	}`, reference, providerRef))
}

// seedProductOrderPayment seeds a PRODUCT order (no booking) and its PENDING collection
// directly — the same shape internal/order.Service.Checkout + ledger.OpenProductOrderPayment
// would have produced, without needing a whole catalogue/stock setup for a webhook-only test.
func (env *webhookEnv) seedProductOrderPayment(t *testing.T, amountPaise int64) (orderID uuid.UUID, reference string) {
	t.Helper()
	customer := uuid.New()
	env.exec(t, "INSERT INTO users (id, phone, name, role) VALUES ($1, $2, 'C', 'CUSTOMER')", customer, "+9190"+customer.String()[:8])
	// A PRODUCT order requires a delivery address (00037_order_delivery_address.sql) — this
	// webhook-only test never reads it back, but the insert must still satisfy the CHECK.
	addressID := uuid.New()
	env.exec(t, `INSERT INTO addresses (id, user_id, line1, city, pincode, geog)
		VALUES ($1, $2, '1 Rd', 'Bengaluru', '560001', ST_MakePoint(77.59,12.97)::geography)`, addressID, customer)
	orderID = uuid.New()
	env.exec(t, "INSERT INTO orders (id, customer_id, total_paise, kind, delivery_address_id) VALUES ($1, $2, $3, 'PRODUCT', $4)", orderID, customer, amountPaise, addressID)
	reference = "SP" + orderID.String()
	env.exec(t, "INSERT INTO payments (booking_id, order_id, amount_paise, reference) VALUES (NULL, $1, $2, $3)", orderID, amountPaise, reference)
	return orderID, reference
}

// ---------------------------------------------------------------------------
// 1. A forged signature is rejected outright — nothing is recorded, nothing is captured. FAILS
// against a handler that skips VerifyWebhook (or verifies a re-serialized body instead of the
// raw bytes): before the fix this would 200 and book REVENUE off an unauthenticated POST.
// ---------------------------------------------------------------------------
func TestWebhookRejectsForgedSignature(t *testing.T) {
	env := newWebhookServer(t)
	orderID, reference := env.seedProductOrderPayment(t, 250000)
	body := webhookPayload(reference, "pay_forged123")

	if code := env.post(t, body, "0000000000000000000000000000000000000000000000000000000000000000", "evt-forged-1"); code != http.StatusUnauthorized {
		t.Fatalf("forged signature = %d, want 401", code)
	}

	var status string
	if err := env.pool.QueryRow(context.Background(), "SELECT status FROM payments WHERE reference=$1", reference).Scan(&status); err != nil {
		t.Fatal(err)
	}
	if status != "PENDING" {
		t.Errorf("payment status after forged webhook = %q, want PENDING (untouched)", status)
	}
	var revenueCount int
	if err := env.pool.QueryRow(context.Background(), "SELECT count(*) FROM ledger_entries WHERE order_id=$1 AND kind='REVENUE'", orderID).Scan(&revenueCount); err != nil {
		t.Fatal(err)
	}
	if revenueCount != 0 {
		t.Errorf("REVENUE entries after forged webhook = %d, want 0", revenueCount)
	}
}

// ---------------------------------------------------------------------------
// 2. A replayed (genuinely signed) payment webhook does not double-credit — the exact concern
// this task calls out by name, because payment providers retry. FAILS against a handler with no
// idempotency guard: before the fix, three identical deliveries would book three REVENUE rows
// for one product order instead of one.
// ---------------------------------------------------------------------------
func TestWebhookIdempotentReplayDoesNotDoubleCredit(t *testing.T) {
	env := newWebhookServer(t)
	orderID, reference := env.seedProductOrderPayment(t, 419900)
	body := webhookPayload(reference, "pay_abc123")
	signature := sign(t, webhookTestSecret, body)

	// Same gateway delivery id three times — the inbox's own dedupe key.
	for attempt := 1; attempt <= 3; attempt++ {
		if code := env.post(t, body, signature, "evt-replay-fixed-id"); code != http.StatusOK {
			t.Fatalf("delivery %d = %d, want 200", attempt, code)
		}
	}
	// A FOURTH delivery under a DIFFERENT gateway event id (a genuinely new delivery id from the
	// provider's side, not merely a retried one) — this must still not double-credit, because
	// CaptureUPIPayment's own CompletionLedgerExists guard is the second, independent line of
	// defence behind the gateway inbox, not a substitute for testing it directly.
	if code := env.post(t, body, signature, "evt-replay-different-id"); code != http.StatusOK {
		t.Fatalf("delivery under a fresh event id = %d, want 200", code)
	}

	var revenueCount int
	var revenueAmount int64
	if err := env.pool.QueryRow(context.Background(),
		"SELECT count(*), COALESCE(sum(amount_paise), 0) FROM ledger_entries WHERE order_id=$1 AND kind='REVENUE'", orderID).
		Scan(&revenueCount, &revenueAmount); err != nil {
		t.Fatal(err)
	}
	if revenueCount != 1 {
		t.Fatalf("REVENUE entries after 4 deliveries = %d, want exactly 1", revenueCount)
	}
	if revenueAmount != 419900 {
		t.Errorf("REVENUE amount = %d, want 419900 (not double-counted)", revenueAmount)
	}

	var paymentStatus, orderStatus string
	if err := env.pool.QueryRow(context.Background(), "SELECT status FROM payments WHERE reference=$1", reference).Scan(&paymentStatus); err != nil {
		t.Fatal(err)
	}
	if paymentStatus != "CAPTURED" {
		t.Errorf("payment status = %q, want CAPTURED", paymentStatus)
	}
	if err := env.pool.QueryRow(context.Background(), "SELECT status FROM orders WHERE id=$1", orderID).Scan(&orderStatus); err != nil {
		t.Fatal(err)
	}
	if orderStatus != "PAID" {
		t.Errorf("order status = %q, want PAID", orderStatus)
	}
}

// ---------------------------------------------------------------------------
// 3. The SAME shared webhook plumbing this task changes (CaptureUPIPayment, now tolerant of a
// nil booking_id) must still capture a SERVICE order's booking payment correctly end to end —
// through the real raw webhook route, not just the admin capture endpoint payments_test.go
// already covers. FAILS if the booking_id-nullable change broke reading the booking's customer
// for the REVENUE row, or broke the booking-collection idempotency path.
// ---------------------------------------------------------------------------
func TestWebhookCapturesBookingPaymentEndToEnd(t *testing.T) {
	env := newWebhookServer(t)

	customer := uuid.New()
	env.exec(t, "INSERT INTO users (id, phone, name, role) VALUES ($1, $2, 'C', 'CUSTOMER')", customer, "+9190"+customer.String()[:8])
	address := uuid.New()
	env.exec(t, `INSERT INTO addresses (id, user_id, line1, city, pincode, geog)
		VALUES ($1, $2, '1 Rd', 'Bengaluru', '560001', ST_MakePoint(77.59,12.97)::geography)`, address, customer)
	orderID := uuid.New()
	env.exec(t, "INSERT INTO orders (id, customer_id, total_paise) VALUES ($1, $2, 59900)", orderID, customer)
	bookingID := uuid.New()
	env.exec(t, "INSERT INTO bookings (id, order_id, customer_id, address_id, state, quoted_total_paise) VALUES ($1, $2, $3, $4, 'COMPLETED', 59900)",
		bookingID, orderID, customer, address)
	reference := "SC" + bookingID.String()
	env.exec(t, "INSERT INTO payments (booking_id, order_id, amount_paise, reference) VALUES ($1, $2, 59900, $3)", bookingID, orderID, reference)

	body := webhookPayload(reference, "pay_booking_xyz")
	signature := sign(t, webhookTestSecret, body)
	if code := env.post(t, body, signature, "evt-booking-1"); code != http.StatusOK {
		t.Fatalf("webhook delivery = %d, want 200", code)
	}

	var revenueCount int
	if err := env.pool.QueryRow(context.Background(),
		"SELECT count(*) FROM ledger_entries WHERE order_id=$1 AND kind='REVENUE' AND customer_id=$2 AND amount_paise=59900",
		orderID, customer).Scan(&revenueCount); err != nil {
		t.Fatal(err)
	}
	if revenueCount != 1 {
		t.Fatalf("REVENUE entries for the booking's order = %d, want 1", revenueCount)
	}

	var paymentStatus, orderStatus string
	if err := env.pool.QueryRow(context.Background(), "SELECT status FROM payments WHERE reference=$1", reference).Scan(&paymentStatus); err != nil {
		t.Fatal(err)
	}
	if paymentStatus != "CAPTURED" {
		t.Errorf("payment status = %q, want CAPTURED", paymentStatus)
	}
	if err := env.pool.QueryRow(context.Background(), "SELECT status FROM orders WHERE id=$1", orderID).Scan(&orderStatus); err != nil {
		t.Fatal(err)
	}
	if orderStatus != "PAID" {
		t.Errorf("order status = %q, want PAID (the new, general MarkOrderPaid behaviour)", orderStatus)
	}
}
