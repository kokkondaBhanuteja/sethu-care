package httpapi_test

import (
	"testing"

	"github.com/google/uuid"

	"github.com/kokkondaBhanuteja/sethu-care/internal/identity"
)

// End-to-end coverage for the admin CUSTOMERS operations, over the same server the other transport
// tests use: the lookup read model and its masking rule, the profile aggregates, the block write
// with its version CAS, and the audit entry the block leaves behind.

// seedCustomer inserts a customer with a known name and phone.
func seedCustomer(t *testing.T, env *testEnv, name, phone string) uuid.UUID {
	t.Helper()
	customerID := uuid.New()
	env.exec(t, "INSERT INTO users (id, phone, name, role) VALUES ($1, $2, $3, 'CUSTOMER')",
		customerID, phone, name)
	return customerID
}

func TestAdminCustomerLookupMasksThePhoneAndCountsBookings(t *testing.T) {
	env := newServer(t)
	token := env.staffToken(t, identity.RoleAdmin)

	customerID := seedCustomer(t, env, "Vikram Rao", "+919812345678")

	got := env.do(t, "GET", "/ops/customers?q=Vikram", "", token)
	if got.code != 200 {
		t.Fatalf("listing customers: got %d, body %s", got.code, got.body)
	}

	items := arrayField(t, got.json, "items")
	if len(items) != 1 {
		t.Fatalf("want exactly one match, got %d", len(items))
	}
	row := objectAt(t, items, 0, "items")

	// The masking rule is the point of the whole read model: a lookup list may never carry a number
	// an operator could read out.
	phone := stringField(t, row, "phone")
	if phone == "+919812345678" {
		t.Errorf("the lookup list served the FULL phone number %q — it must be masked at the source", phone)
	}
	if phone != "+91 •••••5678" {
		t.Errorf("masked phone: got %q, want %q", phone, "+91 •••••5678")
	}
	if id := stringField(t, row, "id"); id != customerID.String() {
		t.Errorf("id: got %q, want %q", id, customerID)
	}
	if status := stringField(t, row, "status"); status != "active" {
		t.Errorf("status: got %q, want active", status)
	}
}

func TestAdminCustomerLookupSearchesPhoneAsWellAsName(t *testing.T) {
	env := newServer(t)
	token := env.staffToken(t, identity.RoleAdmin)

	seedCustomer(t, env, "Anita Desai", "+919800000011")
	seedCustomer(t, env, "Rahul Mehta", "+919700000022")

	got := env.do(t, "GET", "/ops/customers?q=9700000022", "", token)
	if got.code != 200 {
		t.Fatalf("searching by phone: got %d, body %s", got.code, got.body)
	}
	items := arrayField(t, got.json, "items")
	if len(items) != 1 {
		t.Fatalf("searching by phone should find exactly the one customer, got %d", len(items))
	}
	if name := stringField(t, objectAt(t, items, 0, "items"), "name"); name != "Rahul Mehta" {
		t.Errorf("matched the wrong customer: %q", name)
	}
}

func TestAdminCustomerProfileServesTheFullPhoneAndRealAggregates(t *testing.T) {
	env := newServer(t)
	token := env.staffToken(t, identity.RoleAdmin)

	customerID, addressID := env.seedCustomerAndAddress(t)

	// Two bookings, one of them cancelled, so the profile's stats have something to report. Each
	// gets its own order: `bookings_one_per_order_idx` holds one visit per purchase in P0/P1.
	for index, state := range []string{"COMPLETED", "CANCELLED"} {
		orderID, bookingID := uuid.New(), uuid.New()
		env.exec(t, "INSERT INTO orders (id, customer_id) VALUES ($1, $2)", orderID, uuid.MustParse(customerID))
		env.exec(t, `INSERT INTO bookings (id, order_id, customer_id, address_id, state, created_at)
			VALUES ($1, $2, $3, $4, $5, now() - make_interval(mins => $6))`,
			bookingID, orderID, uuid.MustParse(customerID), uuid.MustParse(addressID), state, index+1)
	}

	got := env.do(t, "GET", "/ops/customers/"+customerID, "", token)
	if got.code != 200 {
		t.Fatalf("reading profile: got %d, body %s", got.code, got.body)
	}

	// The profile is the ONE place the full number is served — the list masks, the profile does not,
	// and that asymmetry is the privacy design (§6.23/§6.24).
	phone := stringField(t, got.json, "phone")
	if len(phone) < 10 || phone[:3] != "+91" {
		t.Errorf("profile phone: got %q, want the full number", phone)
	}

	stats := objectField(t, got.json, "stats")
	if total := numberField(t, stats, "totalBookings"); total != 2 {
		t.Errorf("totalBookings: got %v, want 2", total)
	}
	if cancelled := numberField(t, stats, "cancelledBookings"); cancelled != 1 {
		t.Errorf("cancelledBookings: got %v, want 1", cancelled)
	}
	// One cancellation out of two bookings — computed server-side so the console never divides.
	if rate := numberField(t, stats, "cancellationRate"); rate != 0.5 {
		t.Errorf("cancellationRate: got %v, want 0.5", rate)
	}

	if addresses := arrayField(t, got.json, "addresses"); len(addresses) != 1 {
		t.Errorf("want the customer's one saved address, got %d", len(addresses))
	}
	if bookings := arrayField(t, got.json, "recentBookings"); len(bookings) != 2 {
		t.Errorf("want both bookings in the history, got %d", len(bookings))
	}
	// A customer never acted on is version 0 — the token the block echoes back.
	if version := numberField(t, got.json, "version"); version != 0 {
		t.Errorf("version: got %v, want 0 for a customer never acted on", version)
	}
}

func TestAdminCustomerProfileIsNotFoundForAnUnknownID(t *testing.T) {
	env := newServer(t)
	token := env.staffToken(t, identity.RoleAdmin)

	if got := env.do(t, "GET", "/ops/customers/"+uuid.NewString(), "", token); got.code != 404 {
		t.Errorf("unknown customer: got %d, want 404 (body %s)", got.code, got.body)
	}
	// A malformed id is the same answer, not a 500 leaking a parse error.
	if got := env.do(t, "GET", "/ops/customers/not-a-uuid", "", token); got.code != 404 {
		t.Errorf("malformed id: got %d, want 404 (body %s)", got.code, got.body)
	}
}

func TestAdminBlockCustomerFlipsStatusAndFlagsTheRecord(t *testing.T) {
	env := newServer(t)
	token := env.staffToken(t, identity.RoleAdmin)

	customerID := seedCustomer(t, env, "Blocked Person", "+919811110000")

	body := `{"reasonCode":"fraud_suspected","note":"Three chargebacks in a week.","version":0}`
	got := adminMutate(t, env, "/ops/customers/"+customerID.String()+"/block", body, token)
	if got.code != 200 {
		t.Fatalf("blocking: got %d, body %s", got.code, got.body)
	}
	if status := stringField(t, got.json, "status"); status != "blocked" {
		t.Errorf("status: got %q, want blocked", status)
	}
	// The first write inserts at version 1, so the console has a fresh token to echo next time.
	if version := numberField(t, got.json, "version"); version != 1 {
		t.Errorf("version after the first block: got %v, want 1", version)
	}

	profile := env.do(t, "GET", "/ops/customers/"+customerID.String(), "", token)
	if profile.code != 200 {
		t.Fatalf("reading the blocked profile: got %d, body %s", profile.code, profile.body)
	}
	if status := stringField(t, profile.json, "status"); status != "blocked" {
		t.Errorf("profile status after block: got %q, want blocked", status)
	}
	if reason := stringField(t, profile.json, "blockedReasonCode"); reason != "fraud_suspected" {
		t.Errorf("blockedReasonCode: got %q, want fraud_suspected", reason)
	}
	// The flag is derived from the standing on every read, so it cannot go stale.
	if flags := arrayField(t, profile.json, "flags"); !containsString(flags, "blocked") {
		t.Errorf("a blocked customer must carry the blocked flag, got %v", flags)
	}
}

func TestAdminBlockCustomerRefusesAStaleVersion(t *testing.T) {
	env := newServer(t)
	token := env.staffToken(t, identity.RoleAdmin)

	customerID := seedCustomer(t, env, "Contested Record", "+919822220000")

	first := adminMutate(t, env, "/ops/customers/"+customerID.String()+"/block",
		`{"reasonCode":"other","note":"First admin wins.","version":0}`, token)
	if first.code != 200 {
		t.Fatalf("first block: got %d, body %s", first.code, first.body)
	}

	// A second admin acting on the record as they READ it — version 0 — must lose, and must be told
	// what the record says now rather than only that they lost.
	second := adminMutate(t, env, "/ops/customers/"+customerID.String()+"/block",
		`{"reasonCode":"other","note":"Second admin is stale.","version":0}`, token)
	if second.code != 409 {
		t.Fatalf("stale block: got %d, want 409 (body %s)", second.code, second.body)
	}
	if code := stringField(t, second.json, "code"); code != "VERSION_CONFLICT" {
		t.Errorf("conflict code: got %q, want VERSION_CONFLICT", code)
	}
	if current := numberField(t, second.json, "currentVersion"); current != 1 {
		t.Errorf("currentVersion: got %v, want 1", current)
	}
}

func TestAdminBlockCustomerWritesAnAuditEntry(t *testing.T) {
	env := newServer(t)
	token := env.staffToken(t, identity.RoleAdmin)

	customerID := seedCustomer(t, env, "Audited Person", "+919833330000")
	got := adminMutate(t, env, "/ops/customers/"+customerID.String()+"/block",
		`{"reasonCode":"safety_incident","note":"Reported by the technician.","version":0}`, token)
	if got.code != 200 {
		t.Fatalf("blocking: got %d, body %s", got.code, got.body)
	}

	// The decision and its record commit together — a block with no trail is the failure the
	// transaction exists to prevent.
	var entries int
	row := env.pool.QueryRow(t.Context(),
		"SELECT count(*) FROM audit_logs WHERE action = 'CUSTOMER_BLOCK' AND entity_id = $1", customerID)
	if err := row.Scan(&entries); err != nil {
		t.Fatalf("counting audit entries: %v", err)
	}
	if entries != 1 {
		t.Errorf("audit entries for the block: got %d, want 1", entries)
	}
}

func TestAdminCustomerOperationsRefuseANonAdmin(t *testing.T) {
	env := newServer(t)
	customerToken := env.staffToken(t, identity.RoleCustomer)

	for _, path := range []string{"/ops/customers", "/ops/customers/" + uuid.NewString()} {
		if got := env.do(t, "GET", path, "", customerToken); got.code != 403 {
			t.Errorf("%s as a customer: got %d, want 403 (body %s)", path, got.code, got.body)
		}
	}
}
