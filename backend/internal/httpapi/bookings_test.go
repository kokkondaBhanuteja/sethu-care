package httpapi_test

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/kokkondaBhanuteja/sethu-care/internal/address"
	"github.com/kokkondaBhanuteja/sethu-care/internal/adminaccount"
	"github.com/kokkondaBhanuteja/sethu-care/internal/alert"
	"github.com/kokkondaBhanuteja/sethu-care/internal/audit"
	"github.com/kokkondaBhanuteja/sethu-care/internal/auth"
	"github.com/kokkondaBhanuteja/sethu-care/internal/booking"
	"github.com/kokkondaBhanuteja/sethu-care/internal/catalog"
	"github.com/kokkondaBhanuteja/sethu-care/internal/customerops"
	"github.com/kokkondaBhanuteja/sethu-care/internal/httpapi"
	"github.com/kokkondaBhanuteja/sethu-care/internal/identity"
	"github.com/kokkondaBhanuteja/sethu-care/internal/joblink"
	"github.com/kokkondaBhanuteja/sethu-care/internal/ledger"
	"github.com/kokkondaBhanuteja/sethu-care/internal/media"
	"github.com/kokkondaBhanuteja/sethu-care/internal/money"
	"github.com/kokkondaBhanuteja/sethu-care/internal/ops"
	"github.com/kokkondaBhanuteja/sethu-care/internal/order"
	"github.com/kokkondaBhanuteja/sethu-care/internal/providerops"
	"github.com/kokkondaBhanuteja/sethu-care/internal/push"
	"github.com/kokkondaBhanuteja/sethu-care/internal/rescue"
	"github.com/kokkondaBhanuteja/sethu-care/internal/reviews"
	"github.com/kokkondaBhanuteja/sethu-care/internal/storage/storagetest"
	"github.com/kokkondaBhanuteja/sethu-care/internal/subscription"
	"github.com/kokkondaBhanuteja/sethu-care/internal/verification"
)

const (
	migrationsDir = "../../db/migrations"
	testSecret    = "test-secret-at-least-thirty-two-bytes-long!!"
)

// The happy path, driven entirely over HTTP as an authenticated customer: create a booking,
// read it, then walk it through the first few transitions.
func TestBookingLifecycleOverHTTP(t *testing.T) {
	env := newServer(t)

	customer, address := env.seedCustomerAndAddress(t)
	variant := env.seedService(t, "599")
	tok := env.token(t, customer, identity.RoleCustomer)

	// POST /bookings -> 201. No customer_id in the body — it comes from the token.
	body := fmt.Sprintf(`{"address_id":%q,"variant_id":%q,"quantity":1}`, address, variant)
	resp := env.do(t, http.MethodPost, "/bookings", body, tok)
	if resp.code != http.StatusCreated {
		t.Fatalf("POST /bookings = %d, want 201; body=%s", resp.code, resp.body)
	}
	if resp.json["state"] != "DRAFT" {
		t.Errorf("created state = %v, want DRAFT", resp.json["state"])
	}
	if got := resp.json["quoted_total_paise"]; got != float64(59900) {
		t.Errorf("quoted_total_paise = %v, want 59900", got)
	}
	bookingID := mustString(t, resp.json, "booking_id")

	resp = env.do(t, http.MethodGet, "/bookings/"+bookingID, "", tok)
	if resp.code != http.StatusOK {
		t.Fatalf("GET = %d, want 200", resp.code)
	}
	assertAllowed(t, resp.json, "CONFIRM", "CANCEL")

	resp = env.do(t, http.MethodPost, "/bookings/"+bookingID+"/transitions", `{"action":"CONFIRM"}`, tok)
	if resp.code != http.StatusOK {
		t.Fatalf("CONFIRM = %d, want 200; body=%s", resp.code, resp.body)
	}
	if resp.json["state"] != "CONFIRMED" {
		t.Errorf("state after CONFIRM = %v, want CONFIRMED", resp.json["state"])
	}
	assertAllowed(t, resp.json, "SEARCH", "ESCALATE", "RESCHEDULE", "CANCEL")
}

// The transition actor is the authenticated user — written to booking_events, taken from the
// token, not any client-supplied value.
func TestActorIsRecordedFromTheToken(t *testing.T) {
	env := newServer(t)
	customer, address := env.seedCustomerAndAddress(t)
	variant := env.seedService(t, "599")
	tok := env.token(t, customer, identity.RoleCustomer)

	body := fmt.Sprintf(`{"address_id":%q,"variant_id":%q,"quantity":1}`, address, variant)
	id := mustString(t, env.do(t, http.MethodPost, "/bookings", body, tok).json, "booking_id")
	env.do(t, http.MethodPost, "/bookings/"+id+"/transitions", `{"action":"CONFIRM"}`, tok)

	var actor uuid.UUID
	if err := env.pool.QueryRow(context.Background(),
		"SELECT actor_user_id FROM booking_events WHERE booking_id=$1 AND action='CONFIRM'", id).
		Scan(&actor); err != nil {
		t.Fatal(err)
	}
	if actor.String() != customer {
		t.Errorf("actor_user_id = %s, want the authenticated customer %s", actor, customer)
	}
}

// Auth gate: no token, or a bad one, is 401; the right token but the wrong role is 403.
func TestAuthGuards(t *testing.T) {
	env := newServer(t)
	_, address := env.seedCustomerAndAddress(t)
	variant := env.seedService(t, "599")
	body := fmt.Sprintf(`{"address_id":%q,"variant_id":%q,"quantity":1}`, address, variant)

	t.Run("no token -> 401", func(t *testing.T) {
		if r := env.do(t, http.MethodPost, "/bookings", body, ""); r.code != http.StatusUnauthorized {
			t.Errorf("no token = %d, want 401", r.code)
		}
	})

	t.Run("garbage token -> 401", func(t *testing.T) {
		if r := env.do(t, http.MethodPost, "/bookings", body, "not.a.jwt"); r.code != http.StatusUnauthorized {
			t.Errorf("garbage token = %d, want 401", r.code)
		}
	})

	t.Run("admin creating a booking -> 403 (only customers book)", func(t *testing.T) {
		// A real admin user, correctly authenticated, but the wrong role for this route.
		admin := uuid.New()
		env.exec(t, "INSERT INTO users (id, phone, name, role) VALUES ($1, $2, 'Ops', 'ADMIN')", admin, "+9198"+admin.String()[:8])
		tok := env.token(t, admin.String(), identity.RoleAdmin)
		if r := env.do(t, http.MethodPost, "/bookings", body, tok); r.code != http.StatusForbidden {
			t.Errorf("admin create = %d, want 403; body=%s", r.code, r.body)
		}
	})
}

// Ownership: a customer may not act on a booking that belongs to someone else, even with a
// valid token and an action their role can normally perform.
func TestCustomerCannotActOnAnothersBooking(t *testing.T) {
	env := newServer(t)
	alice, address := env.seedCustomerAndAddress(t)
	variant := env.seedService(t, "599")
	aliceToken := env.token(t, alice, identity.RoleCustomer)

	body := fmt.Sprintf(`{"address_id":%q,"variant_id":%q,"quantity":1}`, address, variant)
	id := mustString(t, env.do(t, http.MethodPost, "/bookings", body, aliceToken).json, "booking_id")

	bobToken := env.staffToken(t, identity.RoleCustomer) // a different customer
	r := env.do(t, http.MethodPost, "/bookings/"+id+"/transitions", `{"action":"CONFIRM"}`, bobToken)
	if r.code != http.StatusForbidden {
		t.Errorf("bob confirming alice's booking = %d, want 403; body=%s", r.code, r.body)
	}
}

// The error mapping — each domain failure to its status code — now behind auth.
func TestErrorMapping(t *testing.T) {
	env := newServer(t)
	customer, address := env.seedCustomerAndAddress(t)
	variant := env.seedService(t, "599")
	tok := env.token(t, customer, identity.RoleCustomer)

	create := func() string {
		body := fmt.Sprintf(`{"address_id":%q,"variant_id":%q,"quantity":1}`, address, variant)
		return mustString(t, env.do(t, http.MethodPost, "/bookings", body, tok).json, "booking_id")
	}

	t.Run("illegal transition -> 422", func(t *testing.T) {
		id := create()
		// CONFIRM is a customer-allowed action, so it reaches the state machine. Confirm once
		// (legal), then again — CONFIRM from CONFIRMED is illegal -> 422, not a role 403.
		if first := env.do(t, http.MethodPost, "/bookings/"+id+"/transitions", `{"action":"CONFIRM"}`, tok); first.code != http.StatusOK {
			t.Fatalf("first CONFIRM = %d, want 200; body=%s", first.code, first.body)
		}
		r := env.do(t, http.MethodPost, "/bookings/"+id+"/transitions", `{"action":"CONFIRM"}`, tok)
		if r.code != http.StatusUnprocessableEntity {
			t.Errorf("illegal transition = %d, want 422; body=%s", r.code, r.body)
		}
	})

	t.Run("role not permitted -> 403", func(t *testing.T) {
		id := create()
		// SEARCH is admin-only; a customer may not perform it, whatever the state.
		r := env.do(t, http.MethodPost, "/bookings/"+id+"/transitions", `{"action":"SEARCH"}`, tok)
		if r.code != http.StatusForbidden {
			t.Errorf("customer SEARCH = %d, want 403; body=%s", r.code, r.body)
		}
	})

	t.Run("missing booking -> 404", func(t *testing.T) {
		r := env.do(t, http.MethodGet, "/bookings/"+uuid.NewString(), "", tok)
		if r.code != http.StatusNotFound {
			t.Errorf("missing booking = %d, want 404", r.code)
		}
	})

	t.Run("unknown action -> 400", func(t *testing.T) {
		id := create()
		r := env.do(t, http.MethodPost, "/bookings/"+id+"/transitions", `{"action":"TELEPORT"}`, tok)
		if r.code != http.StatusBadRequest {
			t.Errorf("unknown action = %d, want 400; body=%s", r.code, r.body)
		}
	})

	t.Run("non-uuid path -> 422", func(t *testing.T) {
		// A malformed path parameter fails schema validation (the id is declared format:uuid),
		// which huma reports as 422 Unprocessable Entity — well-formed request, invalid value.
		r := env.do(t, http.MethodGet, "/bookings/not-a-uuid", "", tok)
		if r.code != http.StatusUnprocessableEntity {
			t.Errorf("non-uuid path = %d, want 422", r.code)
		}
	})

	t.Run("unknown json field -> 422", func(t *testing.T) {
		// Unknown body properties are rejected (additionalProperties:false), as a huma schema
		// validation failure — 422, the standard for a well-formed but invalid body.
		body := fmt.Sprintf(`{"address_id":%q,"variant_id":%q,"quantity":1,"surprise":true}`, address, variant)
		r := env.do(t, http.MethodPost, "/bookings", body, tok)
		if r.code != http.StatusUnprocessableEntity {
			t.Errorf("unknown field = %d, want 422; body=%s", r.code, r.body)
		}
	})

	t.Run("nonexistent variant -> 404", func(t *testing.T) {
		body := fmt.Sprintf(`{"address_id":%q,"variant_id":%q,"quantity":1}`, address, uuid.NewString())
		r := env.do(t, http.MethodPost, "/bookings", body, tok)
		if r.code != http.StatusNotFound {
			t.Errorf("nonexistent variant = %d, want 404; body=%s", r.code, r.body)
		}
	})

	t.Run("zero quantity -> 400", func(t *testing.T) {
		body := fmt.Sprintf(`{"address_id":%q,"variant_id":%q,"quantity":0}`, address, variant)
		r := env.do(t, http.MethodPost, "/bookings", body, tok)
		if r.code != http.StatusBadRequest {
			t.Errorf("zero quantity = %d, want 400", r.code)
		}
	})
}

// Concurrent double-CONFIRM over HTTP: exactly one 200, the other 409-or-422 — never two 200s.
func TestConcurrentTransitionSurfacesAsConflictOr422(t *testing.T) {
	env := newServer(t)
	customer, address := env.seedCustomerAndAddress(t)
	variant := env.seedService(t, "599")
	tok := env.token(t, customer, identity.RoleCustomer)

	body := fmt.Sprintf(`{"address_id":%q,"variant_id":%q,"quantity":1}`, address, variant)
	id := mustString(t, env.do(t, http.MethodPost, "/bookings", body, tok).json, "booking_id")

	codes := make(chan int, 2)
	for range 2 {
		go func() {
			codes <- env.do(t, http.MethodPost, "/bookings/"+id+"/transitions", `{"action":"CONFIRM"}`, tok).code
		}()
	}
	codeA, codeB := <-codes, <-codes

	ok, lost := 0, 0
	for _, code := range []int{codeA, codeB} {
		switch code {
		case http.StatusOK:
			ok++
		case http.StatusConflict, http.StatusUnprocessableEntity:
			lost++
		default:
			t.Errorf("unexpected status %d", code)
		}
	}
	if ok != 1 || lost != 1 {
		t.Errorf("got %d OK and %d lost, want exactly 1 and 1", ok, lost)
	}
}

// ---------------------------------------------------------------------------

type testEnv struct {
	srv           *httptest.Server
	pool          *pgxpool.Pool
	signer        *auth.Signer
	verifier      *verification.Service
	jobLinks      *joblink.Service
	subscriptions *subscription.Service
}

func newServer(t *testing.T) *testEnv {
	t.Helper()
	pool := storagetest.NewPool(t, migrationsDir)
	signer, err := auth.NewSigner(testSecret, time.Hour)
	if err != nil {
		t.Fatalf("signer: %v", err)
	}
	log := slog.New(slog.NewTextHandler(io.Discard, nil))

	subscriptionService := subscription.NewService(pool)
	// WithDiscountResolver is wired into EVERY test server, not only the subscription-specific
	// tests — this is what proves the seam is inert by default: a customer with no subscription
	// row must be priced identically whether or not the resolver is wired at all. If wiring it
	// unconditionally ever changed an existing test's expected total, that itself would be the
	// bug this setup is designed to catch.
	bookingService := booking.NewService(pool, booking.WithDiscountResolver(subscriptionService.ResolveDiscountBps))
	identityService := identity.NewService(pool)
	opsService := ops.New(pool, bookingService)
	verifier := verification.NewService(pool)
	reviewer := reviews.NewService(pool)
	ledgerService := ledger.NewService(pool)
	auditService := audit.NewService(pool)
	jobLinkService := joblink.NewService(pool, joblink.DefaultTTL)
	mux := http.NewServeMux()
	catalogService := catalog.New(pool)
	addressService := address.New(pool)
	api := httpapi.NewHumaAPI(mux, signer, httpapi.WithJobLinks(jobLinkService))
	httpapi.RegisterAll(api, httpapi.Dependencies{
		Identity:      identityService,
		Catalog:       catalogService,
		Order:         order.NewService(pool, catalogService, addressService),
		Address:       addressService,
		Ops:           opsService,
		Ledger:        ledgerService,
		Audit:         auditService,
		Alert:         alert.NewService(pool),
		Rescue:        rescue.New(pool, bookingService, ledgerService, auditService),
		Providers:     providerops.NewService(pool, identityService, opsService, bookingService),
		Customers:     customerops.NewService(pool),
		AdminAccounts: adminaccount.NewService(pool, identityService),
		Verification:  verifier,
		Booking:       bookingService,
		Reviews:       reviewer,
		Subscription:  subscriptionService,
		Push:          push.NewService(pool, push.NoopSender{}, log),
		Cloudinary:    media.NewCloudinary("democloud", "demokey", "demosecret"),
		Signer:        signer,
		UPIVPA:        "sethucare@upi",
		UPIPayee:      "SETHU-CARE",
		DevEchoOTP:    true,
		Logger:        log,
	})

	srv := httptest.NewServer(mux)
	t.Cleanup(srv.Close)
	return &testEnv{
		srv: srv, pool: pool, signer: signer, verifier: verifier, jobLinks: jobLinkService,
		subscriptions: subscriptionService,
	}
}

// staffToken provisions a user of the given role and returns a token for them — for testing
// routes that need a specific role (e.g. admin-only catalog writes).
func (env *testEnv) staffToken(t *testing.T, role identity.Role) string {
	t.Helper()
	id := uuid.New()
	env.exec(t, "INSERT INTO users (id, phone, name, role) VALUES ($1, $2, 'Staff', $3)",
		id, "+9199"+id.String()[:8], string(role))
	return env.token(t, id.String(), role)
}

// token mints a Bearer token for a user id and role.
func (env *testEnv) token(t *testing.T, id string, role identity.Role) string {
	t.Helper()
	uid, err := uuid.Parse(id)
	if err != nil {
		t.Fatalf("bad uuid %q: %v", id, err)
	}
	tok, err := env.signer.Issue(auth.AuthedUser{ID: uid, Role: role})
	if err != nil {
		t.Fatalf("issuing token: %v", err)
	}
	return tok
}

type result struct {
	code int
	body string
	json map[string]any
}

// do issues a request; a non-empty token is sent as a Bearer Authorization header.
func (env *testEnv) do(t *testing.T, method, path, body, token string) result {
	t.Helper()

	var request *http.Request
	var err error
	if body == "" {
		request, err = http.NewRequest(method, env.srv.URL+path, nil)
	} else {
		request, err = http.NewRequest(method, env.srv.URL+path, strings.NewReader(body))
	}
	if err != nil {
		t.Fatalf("building request: %v", err)
	}
	if token != "" {
		request.Header.Set("Authorization", "Bearer "+token)
	}

	resp, err := env.srv.Client().Do(request)
	if err != nil {
		t.Fatalf("doing request: %v", err)
	}
	defer func() {
		if err := resp.Body.Close(); err != nil {
			t.Logf("closing response body: %v", err)
		}
	}()

	buf := new(bytes.Buffer)
	if _, err := buf.ReadFrom(resp.Body); err != nil {
		t.Fatalf("reading body: %v", err)
	}

	out := result{code: resp.StatusCode, body: buf.String()}
	if buf.Len() > 0 {
		if err := json.Unmarshal(buf.Bytes(), &out.json); err != nil {
			t.Logf("response body was not json (%v): %s", err, out.body)
		}
	}
	return out
}

func mustString(t *testing.T, m map[string]any, key string) string {
	t.Helper()
	v, ok := m[key].(string)
	if !ok {
		t.Fatalf("response field %q missing or not a string in %v", key, m)
	}
	return v
}

func asArray(t *testing.T, v any) []any {
	t.Helper()
	a, ok := v.([]any)
	if !ok {
		t.Fatalf("expected a json array, got %T: %v", v, v)
	}
	return a
}

func asObject(t *testing.T, v any) map[string]any {
	t.Helper()
	m, ok := v.(map[string]any)
	if !ok {
		t.Fatalf("expected a json object, got %T: %v", v, v)
	}
	return m
}

func assertAllowed(t *testing.T, body map[string]any, want ...string) {
	t.Helper()
	raw, ok := body["allowed_actions"].([]any)
	if !ok {
		t.Fatalf("allowed_actions missing or not an array: %v", body["allowed_actions"])
	}
	got := map[string]bool{}
	for _, entry := range raw {
		if actionName, ok := entry.(string); ok {
			got[actionName] = true
		}
	}
	if len(got) != len(want) {
		t.Errorf("allowed_actions = %v, want exactly %v", raw, want)
	}
	for _, wantedAction := range want {
		if !got[wantedAction] {
			t.Errorf("allowed_actions %v missing %q", raw, wantedAction)
		}
	}
}

func (env *testEnv) seedCustomerAndAddress(t *testing.T) (customer, address string) {
	t.Helper()
	c := uuid.New()
	a := uuid.New()
	env.exec(t, "INSERT INTO users (id, phone, name, role) VALUES ($1, $2, 'C', 'CUSTOMER')", c, "+9190"+c.String()[:8])
	env.exec(t, `INSERT INTO addresses (id, user_id, line1, city, pincode, geog)
		VALUES ($1, $2, '1 Rd', 'Bengaluru', '560001', ST_MakePoint(77.59,12.97)::geography)`, a, c)
	return c.String(), a.String()
}

func (env *testEnv) seedService(t *testing.T, rupees string) string {
	t.Helper()
	cat, svc, variant := uuid.New(), uuid.New(), uuid.New()
	env.exec(t, "INSERT INTO categories (id, name, slug) VALUES ($1, 'AC', $2)", cat, "ac-"+cat.String()[:8])
	env.exec(t, "INSERT INTO services (id, category_id, name, slug) VALUES ($1, $2, 'AC Service', $3)", svc, cat, "svc-"+svc.String()[:8])
	price, err := money.FromRupees(rupees)
	if err != nil {
		t.Fatalf("bad seed price %q: %v", rupees, err)
	}
	env.exec(t, "INSERT INTO service_variants (id, service_id, name, base_price_paise) VALUES ($1, $2, 'Standard', $3)", variant, svc, price.Paise())
	return variant.String()
}

func (env *testEnv) exec(t *testing.T, sql string, args ...any) {
	t.Helper()
	if _, err := env.pool.Exec(context.Background(), sql, args...); err != nil {
		t.Fatalf("seed exec: %v\n  %s", err, sql)
	}
}

// technicianWithToken provisions a fresh technician (a users row plus its technicians row) and
// returns both the id and a session token, for tests that must act on the technician through a
// direct-write path (e.g. suspending them) as well as call the API as them.
func (env *testEnv) technicianWithToken(t *testing.T) (uuid.UUID, string) {
	t.Helper()
	technicianID := uuid.New()
	env.exec(t, "INSERT INTO users (id, phone, name, role) VALUES ($1, $2, 'Technician', 'TECHNICIAN')",
		technicianID, "+9193"+technicianID.String()[:8])
	env.exec(t, "INSERT INTO technicians (user_id, city, is_online) VALUES ($1, 'Bengaluru', false)", technicianID)
	return technicianID, env.token(t, technicianID.String(), identity.RoleTechnician)
}

// customerToken provisions a fresh customer and returns a session token for them.
func (env *testEnv) customerToken(t *testing.T) string {
	t.Helper()
	customerID := uuid.New()
	env.exec(t, "INSERT INTO users (id, phone, name, role) VALUES ($1, $2, 'Customer', 'CUSTOMER')",
		customerID, "+9194"+customerID.String()[:8])
	return env.token(t, customerID.String(), identity.RoleCustomer)
}

// suspendTechnician writes a standing directly, so the test does not depend on the admin HTTP
// surface staying shaped as it is today.
func (env *testEnv) suspendTechnician(t *testing.T, technicianID uuid.UUID, reasonCode, note string) {
	t.Helper()
	env.exec(t,
		`INSERT INTO provider_admin_states (technician_id, standing, reason_code, note, suspended_until, version)
		 VALUES ($1, 'SUSPENDED', $2, $3, now() + interval '7 days', 1)
		 ON CONFLICT (technician_id) DO UPDATE
		   SET standing = 'SUSPENDED', reason_code = $2, note = $3,
		       suspended_until = now() + interval '7 days', version = provider_admin_states.version + 1`,
		technicianID, reasonCode, note)
}

// blockTechnician writes a BLOCKED standing directly, so the test does not depend on the admin
// HTTP surface staying shaped as it is today. Mirrors suspendTechnician's shape.
func (env *testEnv) blockTechnician(t *testing.T, technicianID uuid.UUID, reasonCode, note string) {
	t.Helper()
	env.exec(t,
		`INSERT INTO provider_admin_states (technician_id, standing, reason_code, note, version)
		 VALUES ($1, 'BLOCKED', $2, $3, 1)
		 ON CONFLICT (technician_id) DO UPDATE
		   SET standing = 'BLOCKED', reason_code = $2, note = $3,
		       suspended_until = NULL, version = provider_admin_states.version + 1`,
		technicianID, reasonCode, note)
}

// completedCashBooking seeds a COMPLETED booking with a CASH_CUSTODY entry already recorded for
// the given technician, so a test can drive /me/cash/deposit without wiring the whole booking
// lifecycle through its transitions. Mirrors what TestCashDepositAndReconciliation sets up by
// hand.
func (env *testEnv) completedCashBooking(t *testing.T, technicianID uuid.UUID) string {
	t.Helper()
	customer, address := env.seedCustomerAndAddress(t)
	orderID := uuid.New()
	env.exec(t, "INSERT INTO orders (id, customer_id) VALUES ($1, $2)", orderID, uuid.MustParse(customer))
	bookingID := uuid.New()
	env.exec(t, `INSERT INTO bookings (id, order_id, customer_id, address_id, state, quoted_total_paise)
		VALUES ($1, $2, $3, $4, 'COMPLETED', 80000)`,
		bookingID, orderID, uuid.MustParse(customer), uuid.MustParse(address))
	env.exec(t, `INSERT INTO ledger_entries (kind, amount_paise, booking_id, technician_id, method, memo)
		VALUES ('CASH_CUSTODY', 80000, $1, $2, 'CASH', 'collected')`, bookingID, technicianID)
	return bookingID.String()
}

// completedBookingToday seeds a booking already in COMPLETED state, assigned to the given
// technician, whose completion event is dated right now — so /me/jobs must keep it: the
// customer rings back an hour later about this morning's work, and the technician still needs
// the address, the notes, and the photos they just took.
func (env *testEnv) completedBookingToday(t *testing.T, technicianID uuid.UUID) string {
	t.Helper()
	return env.completedBookingAt(t, technicianID, time.Now())
}

// completedBookingDaysAgo seeds a COMPLETED booking whose completion event is dated the given
// number of days back — so /me/jobs must NOT surface it. History is out of scope for this
// slice; the list must not grow without bound.
func (env *testEnv) completedBookingDaysAgo(t *testing.T, technicianID uuid.UUID, daysAgo int) string {
	t.Helper()
	return env.completedBookingAt(t, technicianID, time.Now().AddDate(0, 0, -daysAgo))
}

// completedBookingAt is the shared fixture: a COMPLETED booking assigned to the technician, plus
// the booking_events row ListTechnicianJobs actually reads its completion timestamp from —
// there is no completed-at column on bookings itself, only the append-only transition log. The
// booking's own created_at/updated_at are left at "now" (irrelevant to the query); only the
// event's created_at is backdated, since that is what decides visibility.
func (env *testEnv) completedBookingAt(t *testing.T, technicianID uuid.UUID, completedAt time.Time) string {
	t.Helper()
	customer, address := env.seedCustomerAndAddress(t)
	variant := env.seedService(t, "800")
	orderID := uuid.New()
	env.exec(t, "INSERT INTO orders (id, customer_id) VALUES ($1, $2)", orderID, uuid.MustParse(customer))
	bookingID := uuid.New()
	env.exec(t, `INSERT INTO bookings (id, order_id, customer_id, address_id, technician_id, state, quoted_total_paise)
		VALUES ($1, $2, $3, $4, $5, 'COMPLETED', 80000)`,
		bookingID, orderID, uuid.MustParse(customer), uuid.MustParse(address), technicianID)
	// ListTechnicianJobs joins booking_items/services to show what was serviced, so the fixture
	// needs a real line item — not just a bookings row — or the job would never surface
	// regardless of the state predicate under test.
	env.exec(t, `INSERT INTO booking_items (booking_id, service_id, variant_id, quantity, line_total_paise)
		VALUES ($1, (SELECT service_id FROM service_variants WHERE id = $2), $2, 1, 80000)`,
		bookingID, uuid.MustParse(variant))
	env.exec(t, `INSERT INTO booking_events (booking_id, from_state, action, to_state, created_at)
		VALUES ($1, 'AWAITING_COMPLETION', 'VERIFY_COMPLETION', 'COMPLETED', $2)`,
		bookingID, completedAt)
	return bookingID.String()
}

// A booking read is a private read. The route declares no role metadata, so any valid session
// reaches the handler — GetFor is the only thing standing between a guessed UUID and another
// customer's address, phone and assigned technician. This test exists because the endpoint
// shipped without that check.
func TestGetBookingRefusesAnotherCustomer(t *testing.T) {
	env := newServer(t)
	alice, address := env.seedCustomerAndAddress(t)
	variant := env.seedService(t, "599")
	aliceToken := env.token(t, alice, identity.RoleCustomer)

	body := fmt.Sprintf(`{"address_id":%q,"variant_id":%q,"quantity":1}`, address, variant)
	id := mustString(t, env.do(t, http.MethodPost, "/bookings", body, aliceToken).json, "booking_id")

	if own := env.do(t, http.MethodGet, "/bookings/"+id, "", aliceToken); own.code != http.StatusOK {
		t.Fatalf("alice reading her own booking = %d, want 200; body=%s", own.code, own.body)
	}

	bobToken := env.staffToken(t, identity.RoleCustomer) // a different customer
	if got := env.do(t, http.MethodGet, "/bookings/"+id, "", bobToken); got.code != http.StatusForbidden {
		t.Errorf("bob reading alice's booking = %d, want 403; body=%s", got.code, got.body)
	}

	// An unassigned technician is not a party either — being staff is not the same as being on
	// the job.
	strangerTech := env.staffToken(t, identity.RoleTechnician)
	if got := env.do(t, http.MethodGet, "/bookings/"+id, "", strangerTech); got.code != http.StatusForbidden {
		t.Errorf("an unassigned technician reading the booking = %d, want 403; body=%s", got.code, got.body)
	}

	// Admin keeps full visibility — ops must be able to read any booking to rescue it.
	if got := env.do(t, http.MethodGet, "/bookings/"+id, "", env.staffToken(t, identity.RoleAdmin)); got.code != http.StatusOK {
		t.Errorf("admin reading the booking = %d, want 200; body=%s", got.code, got.body)
	}
}

// GET /bookings/{id} regressed slice 1's SMS-link job screen: it carried the customer's name and
// phone (JobResponse), and the session route that replaced it (BookingResponse) carried neither —
// a technician sent to an address with no way to call ahead. This pins the fix: the assigned
// technician gets the same contact details back, a customer reading their own booking is
// unaffected, and a non-party is still refused, because widening a response is exactly when an
// ownership check gets accidentally loosened.
//
// Would fail if reverted: without the fix `customer_name`/`customer_phone` are absent from every
// caller's response (bookingResponse never set them), so the technician assertion fails first.
func TestGetBookingCarriesCustomerContactForTheAssignedTechnician(t *testing.T) {
	env := newServer(t)
	adminToken := env.staffToken(t, identity.RoleAdmin)

	customerID := uuid.New()
	const customerName = "Priya Sharma"
	const customerPhone = "+919000000042"
	env.exec(t, "INSERT INTO users (id, phone, name, role) VALUES ($1, $2, $3, 'CUSTOMER')",
		customerID, customerPhone, customerName)
	addressID := uuid.New()
	env.exec(t, `INSERT INTO addresses (id, user_id, line1, city, pincode, geog)
		VALUES ($1, $2, '1 Rd', 'Bengaluru', '560001', ST_MakePoint(77.59,12.97)::geography)`,
		addressID, customerID)
	variant := env.seedService(t, "599")
	customerToken := env.token(t, customerID.String(), identity.RoleCustomer)

	body := fmt.Sprintf(`{"address_id":%q,"variant_id":%q,"quantity":1}`, addressID, variant)
	bookingID := mustString(t, env.do(t, http.MethodPost, "/bookings", body, customerToken).json, "booking_id")

	technicianID, technicianToken := env.technicianWithToken(t)
	for _, step := range []string{
		`{"action":"CONFIRM"}`,
		`{"action":"SEARCH"}`,
		fmt.Sprintf(`{"action":"ASSIGN","technician_id":%q}`, technicianID),
	} {
		if got := env.do(t, http.MethodPost, "/bookings/"+bookingID+"/transitions", step, adminToken); got.code != http.StatusOK {
			t.Fatalf("driving %s: got %d, body %s", step, got.code, got.body)
		}
	}

	// The assigned technician: the whole point of this test. Without these two fields the
	// technician has an address and nobody to call at the door.
	techView := env.do(t, http.MethodGet, "/bookings/"+bookingID, "", technicianToken)
	if techView.code != http.StatusOK {
		t.Fatalf("technician GET /bookings/%s = %d, want 200; body=%s", bookingID, techView.code, techView.body)
	}
	if name := mustString(t, techView.json, "customer_name"); name != customerName {
		t.Errorf("technician's customer_name = %q, want %q", name, customerName)
	}
	if phone := mustString(t, techView.json, "customer_phone"); phone != customerPhone {
		t.Errorf("technician's customer_phone = %q, want %q", phone, customerPhone)
	}

	// The customer reading their own booking: no regression, and seeing your own name and number
	// back is harmless — DetailFor only ever serves a party, and the customer IS the party here.
	ownView := env.do(t, http.MethodGet, "/bookings/"+bookingID, "", customerToken)
	if ownView.code != http.StatusOK {
		t.Fatalf("customer GET own booking = %d, want 200; body=%s", ownView.code, ownView.body)
	}
	if phone := mustString(t, ownView.json, "customer_phone"); phone != customerPhone {
		t.Errorf("customer's own customer_phone = %q, want %q", phone, customerPhone)
	}

	// A non-party still gets 403. Asserted explicitly, not inferred from TestGetBookingRefusesAnotherCustomer
	// above: adding fields to a response is exactly the kind of change that can loosen an ownership
	// check by accident, so this must be proven again here rather than assumed.
	strangerToken := env.customerToken(t)
	if r := env.do(t, http.MethodGet, "/bookings/"+bookingID, "", strangerToken); r.code != http.StatusForbidden {
		t.Errorf("a non-party reading the booking = %d, want 403; body=%s", r.code, r.body)
	}
}

// A customer who deletes their account is anonymised in place (identity.DeleteAccount), not
// erased — the append-only ledger and booking_events still reference them, and a technician can
// still be actively on their job when it happens. The phone must not render as the scrubbed
// bookkeeping token (`deleted:<uuid>`), which looks like a value but is not a number anyone could
// dial; the name is left as the scrub's own "Deleted user", which is honest.
//
// Would fail if reverted: without the fix, GetBookingDetail's customer_phone was never selected at
// all (this test would fail on the missing field before it even reached the scrub-specific
// assertion) — so this also stands as a second, independent proof of the base case.
func TestGetBookingOmitsPhoneForADeletedCustomer(t *testing.T) {
	env := newServer(t)
	adminToken := env.staffToken(t, identity.RoleAdmin)

	customerID, address := env.seedCustomerAndAddress(t)
	variant := env.seedService(t, "599")
	customerToken := env.token(t, customerID, identity.RoleCustomer)

	body := fmt.Sprintf(`{"address_id":%q,"variant_id":%q,"quantity":1}`, address, variant)
	bookingID := mustString(t, env.do(t, http.MethodPost, "/bookings", body, customerToken).json, "booking_id")

	technicianID, technicianToken := env.technicianWithToken(t)
	for _, step := range []string{
		`{"action":"CONFIRM"}`,
		`{"action":"SEARCH"}`,
		fmt.Sprintf(`{"action":"ASSIGN","technician_id":%q}`, technicianID),
	} {
		if got := env.do(t, http.MethodPost, "/bookings/"+bookingID+"/transitions", step, adminToken); got.code != http.StatusOK {
			t.Fatalf("driving %s: got %d, body %s", step, got.code, got.body)
		}
	}

	// The customer deletes their own account mid-job — DELETE /me anonymises in place rather than
	// erasing, exactly so an already-assigned booking keeps working.
	if r := env.do(t, http.MethodDelete, "/me", "", customerToken); r.code != http.StatusNoContent {
		t.Fatalf("DELETE /me = %d, want 204; body=%s", r.code, r.body)
	}

	got := env.do(t, http.MethodGet, "/bookings/"+bookingID, "", technicianToken)
	if got.code != http.StatusOK {
		t.Fatalf("technician GET /bookings/%s after customer deletion = %d, want 200; body=%s",
			bookingID, got.code, got.body)
	}
	if name := mustString(t, got.json, "customer_name"); name != "Deleted user" {
		t.Errorf("customer_name after deletion = %q, want %q", name, "Deleted user")
	}
	if _, present := got.json["customer_phone"]; present {
		t.Errorf("customer_phone after deletion = %v, want absent, not the scrubbed bookkeeping token", got.json["customer_phone"])
	}
}

// The customer attests, in their own app, with no code.
//
// This is the whole point of the slice: the dual-OTP existed because the customer had no app,
// and a code read aloud to a technician is weaker evidence than a tap from the customer's own
// authenticated session. Two things have to be true for it to work, and only one of them is
// obvious — the role must be permitted (CanPerform), AND the handler must stop attaching the OTP
// guard, which it keys off the ACTION rather than the caller. Miss the second and attestation
// still demands the code.
func TestCustomerAttestsWithoutACode(t *testing.T) {
	env := newServer(t)
	customer, address := env.seedCustomerAndAddress(t)
	variant := env.seedService(t, "599")
	customerToken := env.token(t, customer, identity.RoleCustomer)
	adminToken := env.staffToken(t, identity.RoleAdmin)

	body := fmt.Sprintf(`{"address_id":%q,"variant_id":%q,"quantity":1}`, address, variant)
	id := mustString(t, env.do(t, http.MethodPost, "/bookings", body, customerToken).json, "booking_id")

	// Drive the job to the customer's door as ops would: confirm, search, assign, depart, arrive.
	technicianID := uuid.New()
	env.exec(t, "INSERT INTO users (id, phone, name, role) VALUES ($1, $2, 'Tech', 'TECHNICIAN')",
		technicianID, "+9193"+technicianID.String()[:8])
	env.exec(t, "INSERT INTO technicians (user_id, city) VALUES ($1, 'Bengaluru')", technicianID)

	for _, step := range []string{
		`{"action":"CONFIRM"}`,
		`{"action":"SEARCH"}`,
		fmt.Sprintf(`{"action":"ASSIGN","technician_id":%q}`, technicianID),
		`{"action":"DEPART"}`,
		`{"action":"ARRIVE"}`,
	} {
		if got := env.do(t, http.MethodPost, "/bookings/"+id+"/transitions", step, adminToken); got.code != http.StatusOK {
			t.Fatalf("driving %s: got %d, body %s", step, got.code, got.body)
		}
	}

	// The moment that matters: no "code" field anywhere in the body.
	started := env.do(t, http.MethodPost, "/bookings/"+id+"/transitions", `{"action":"VERIFY_START"}`, customerToken)
	if started.code != http.StatusOK {
		t.Fatalf("customer attesting start: got %d, want 200; body=%s", started.code, started.body)
	}
	if state := mustString(t, started.json, "state"); state != "IN_PROGRESS" {
		t.Errorf("state after attesting start: got %q, want IN_PROGRESS", state)
	}

	if got := env.do(t, http.MethodPost, "/bookings/"+id+"/transitions", `{"action":"REQUEST_COMPLETION"}`, adminToken); got.code != http.StatusOK {
		t.Fatalf("requesting completion: got %d, body %s", got.code, got.body)
	}

	done := env.do(t, http.MethodPost, "/bookings/"+id+"/transitions",
		`{"action":"VERIFY_COMPLETION","payment_method":"UPI"}`, customerToken)
	if done.code != http.StatusOK {
		t.Fatalf("customer attesting completion: got %d, want 200; body=%s", done.code, done.body)
	}
	if state := mustString(t, done.json, "state"); state != "COMPLETED" {
		t.Errorf("state after attesting completion: got %q, want COMPLETED", state)
	}
}

// A technician still needs the code. Attestation widened WHO may verify; it must not have
// removed the proof a technician has to supply, or the trust model is gone rather than moved.
func TestTechnicianStillNeedsTheCode(t *testing.T) {
	env := newServer(t)
	customer, address := env.seedCustomerAndAddress(t)
	variant := env.seedService(t, "599")
	customerToken := env.token(t, customer, identity.RoleCustomer)
	adminToken := env.staffToken(t, identity.RoleAdmin)

	body := fmt.Sprintf(`{"address_id":%q,"variant_id":%q,"quantity":1}`, address, variant)
	id := mustString(t, env.do(t, http.MethodPost, "/bookings", body, customerToken).json, "booking_id")

	technicianID := uuid.New()
	env.exec(t, "INSERT INTO users (id, phone, name, role) VALUES ($1, $2, 'Tech', 'TECHNICIAN')",
		technicianID, "+9194"+technicianID.String()[:8])
	env.exec(t, "INSERT INTO technicians (user_id, city) VALUES ($1, 'Bengaluru')", technicianID)
	technicianToken := env.token(t, technicianID.String(), identity.RoleTechnician)

	for _, step := range []string{
		`{"action":"CONFIRM"}`,
		`{"action":"SEARCH"}`,
		fmt.Sprintf(`{"action":"ASSIGN","technician_id":%q}`, technicianID),
	} {
		if got := env.do(t, http.MethodPost, "/bookings/"+id+"/transitions", step, adminToken); got.code != http.StatusOK {
			t.Fatalf("driving %s: got %d, body %s", step, got.code, got.body)
		}
	}
	for _, step := range []string{`{"action":"DEPART"}`, `{"action":"ARRIVE"}`} {
		if got := env.do(t, http.MethodPost, "/bookings/"+id+"/transitions", step, technicianToken); got.code != http.StatusOK {
			t.Fatalf("technician driving %s: got %d, body %s", step, got.code, got.body)
		}
	}

	got := env.do(t, http.MethodPost, "/bookings/"+id+"/transitions", `{"action":"VERIFY_START"}`, technicianToken)
	if got.code != http.StatusBadRequest {
		t.Errorf("technician verifying with no code: got %d, want 400; body=%s", got.code, got.body)
	}
}
