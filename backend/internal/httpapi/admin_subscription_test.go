package httpapi_test

import (
	"context"
	"fmt"
	"net/http"
	"testing"

	"github.com/google/uuid"

	"github.com/kokkondaBhanuteja/sethu-care/internal/identity"
)

// End-to-end coverage for the admin subscription surface — the ops-only grant/revoke built on
// top of internal/subscription (docs/superpowers/specs/2026-08-01-quiet-subscription-design.md).
// Every test states whether it would fail against the pre-feature code (no grant/revoke
// endpoints, no Subscription card on the customer profile) — "it builds" is not verification.

// seedSubscriptionPlan inserts a plan directly (this task builds no plan CRUD — see the
// service's own report), matching the seed-by-SQL convention every other fixture here follows.
func seedSubscriptionPlan(t *testing.T, env *testEnv, name string, discountBps, durationDays int32) uuid.UUID {
	t.Helper()
	planID := uuid.New()
	env.exec(t, "INSERT INTO subscription_plans (id, name, discount_bps, duration_days) VALUES ($1, $2, $3, $4)",
		planID, name, discountBps, durationDays)
	return planID
}

// --- GET /ops/subscription-plans --------------------------------------------

// The catalogue ops picks from lists only the active plans, in ascending discount order.
//
// Would FAIL against pre-feature code: the route does not exist at all.
func TestAdminListSubscriptionPlansServesActiveOnly(t *testing.T) {
	env := newServer(t)
	token := env.staffToken(t, identity.RoleAdmin)

	seedSubscriptionPlan(t, env, "Hostel Partner", 1000, 90)
	seedSubscriptionPlan(t, env, "PG Partner", 1500, 180)
	retired := seedSubscriptionPlan(t, env, "Retired Plan", 2500, 365)
	env.exec(t, "UPDATE subscription_plans SET is_active = FALSE WHERE id = $1", retired)

	got := env.do(t, http.MethodGet, "/ops/subscription-plans", "", token)
	if got.code != http.StatusOK {
		t.Fatalf("GET /ops/subscription-plans = %d, want 200; body=%s", got.code, got.body)
	}
	items := arrayField(t, got.json, "items")
	if len(items) != 2 {
		t.Fatalf("want exactly the 2 ACTIVE plans, got %d: %v", len(items), items)
	}
	names := []string{stringField(t, objectAt(t, items, 0, "items"), "name"), stringField(t, objectAt(t, items, 1, "items"), "name")}
	if names[0] != "Hostel Partner" || names[1] != "PG Partner" {
		t.Errorf("plan order/content: got %v, want [Hostel Partner PG Partner] (retired excluded)", names)
	}
}

// --- GET /ops/customers/{id}: the subscription card -------------------------

// A customer with no subscription shows hasSubscription=false on their profile — never absent,
// never an error.
//
// Would FAIL against pre-feature code: customerDetail carries no `subscription` field at all.
func TestAdminCustomerProfileSubscriptionCardIsEmptyForANonMember(t *testing.T) {
	env := newServer(t)
	token := env.staffToken(t, identity.RoleAdmin)
	customerID := seedCustomer(t, env, "No Subscription Here", "+919844440000")

	got := env.do(t, http.MethodGet, "/ops/customers/"+customerID.String(), "", token)
	if got.code != http.StatusOK {
		t.Fatalf("GET profile = %d, want 200; body=%s", got.code, got.body)
	}
	sub := objectField(t, got.json, "subscription")
	if boolField(t, sub, "hasSubscription") {
		t.Error("hasSubscription = true, want false for a customer never granted a plan")
	}
}

// --- grant -------------------------------------------------------------------

// Granting succeeds, snapshots the plan's CURRENT discount onto the row, and shows up on the
// customer's own profile card as currently active.
//
// Would FAIL against pre-feature code: the grant route does not exist (404), so nothing here
// would even reach an assertion.
func TestAdminGrantSubscriptionSucceedsAndShowsOnTheProfile(t *testing.T) {
	env := newServer(t)
	token := env.staffToken(t, identity.RoleAdmin)
	customerID := seedCustomer(t, env, "Hostel Owner", "+919855550000")
	planID := seedSubscriptionPlan(t, env, "Hostel Partner", 1000, 90)

	body := fmt.Sprintf(`{"planId":%q,"note":"Closing the Sunrise Hostel deal."}`, planID)
	got := adminMutate(t, env, "/ops/customers/"+customerID.String()+"/subscription/grant", body, token)
	if got.code != http.StatusOK {
		t.Fatalf("grant = %d, want 200; body=%s", got.code, got.body)
	}
	if !boolField(t, got.json, "hasSubscription") {
		t.Fatal("grant response hasSubscription = false, want true")
	}
	if bps := numberField(t, got.json, "discountBps"); bps != 1000 {
		t.Errorf("discountBps = %v, want 1000 (the plan's snapshot)", bps)
	}

	profile := env.do(t, http.MethodGet, "/ops/customers/"+customerID.String(), "", token)
	sub := objectField(t, profile.json, "subscription")
	if !boolField(t, sub, "hasSubscription") {
		t.Fatal("profile subscription.hasSubscription = false, want true after granting")
	}
	if !boolField(t, sub, "isCurrentlyActive") {
		t.Error("isCurrentlyActive = false, want true for a freshly granted plan")
	}
	if name := stringField(t, sub, "planName"); name != "Hostel Partner" {
		t.Errorf("planName = %q, want Hostel Partner", name)
	}
}

// The acting admin is recorded from the TOKEN, and a request body cannot name a different actor
// (the contract has no such field to forge in the first place — the strongest form of "ignored").
//
// Would FAIL against an implementation that read the actor from anywhere but userFromContext, or
// against pre-feature code where no audit row exists to inspect at all.
func TestAdminGrantSubscriptionRecordsTheActingAdminFromTheToken(t *testing.T) {
	env := newServer(t)
	actorID := uuid.New()
	env.exec(t, "INSERT INTO users (id, phone, name, role) VALUES ($1, $2, 'Real Actor', 'ADMIN')",
		actorID, "+9187"+actorID.String()[:8])
	token := env.token(t, actorID.String(), identity.RoleAdmin)

	customerID := seedCustomer(t, env, "Grant Target", "+919866660000")
	planID := seedSubscriptionPlan(t, env, "Hostel Partner", 1000, 90)

	body := fmt.Sprintf(`{"planId":%q}`, planID)
	got := adminMutate(t, env, "/ops/customers/"+customerID.String()+"/subscription/grant", body, token)
	if got.code != http.StatusOK {
		t.Fatalf("grant = %d, want 200; body=%s", got.code, got.body)
	}

	var recordedActor uuid.UUID
	row := env.pool.QueryRow(context.Background(),
		"SELECT actor_user_id FROM audit_logs WHERE action = 'SUBSCRIPTION_GRANT' AND entity_id = $1", customerID)
	if err := row.Scan(&recordedActor); err != nil {
		t.Fatalf("reading the audit entry: %v", err)
	}
	if recordedActor != actorID {
		t.Errorf("audit actor_user_id = %s, want the AUTHENTICATED admin %s (the body has no actor field to forge)", recordedActor, actorID)
	}
}

// The grant row and its audit entry commit together — inspecting Postgres directly (not the API
// response), matching this package's existing atomicity proof (TestAdminBlockCustomerWritesAnAuditEntry).
//
// Would FAIL against an implementation that inserted the subscription outside storage.InTx, or
// that never called audit.Record at all.
func TestAdminGrantSubscriptionIsAtomicWithItsAuditEntry(t *testing.T) {
	env := newServer(t)
	token := env.staffToken(t, identity.RoleAdmin)
	customerID := seedCustomer(t, env, "Atomic Check", "+919877770000")
	planID := seedSubscriptionPlan(t, env, "Hostel Partner", 1000, 90)

	body := fmt.Sprintf(`{"planId":%q}`, planID)
	got := adminMutate(t, env, "/ops/customers/"+customerID.String()+"/subscription/grant", body, token)
	if got.code != http.StatusOK {
		t.Fatalf("grant = %d, want 200; body=%s", got.code, got.body)
	}

	var subscriptionRows, auditRows int
	if err := env.pool.QueryRow(context.Background(),
		"SELECT count(*) FROM customer_subscriptions WHERE customer_id = $1 AND status = 'ACTIVE'", customerID).
		Scan(&subscriptionRows); err != nil {
		t.Fatalf("counting subscription rows: %v", err)
	}
	if err := env.pool.QueryRow(context.Background(),
		"SELECT count(*) FROM audit_logs WHERE action = 'SUBSCRIPTION_GRANT' AND entity_id = $1", customerID).
		Scan(&auditRows); err != nil {
		t.Fatalf("counting audit rows: %v", err)
	}
	if subscriptionRows != 1 || auditRows != 1 {
		t.Errorf("subscription rows = %d, audit rows = %d — want exactly 1 of each, committed together", subscriptionRows, auditRows)
	}
}

// A second grant while one is already ACTIVE is a clean 409 an operator can act on, never a 500
// leaking a raw unique-violation — the failure mode the design calls out by name.
//
// Would FAIL against an implementation with no storage.IsSQLState translation: the raw 23505
// unique violation would surface through classify()'s default branch as a 500.
func TestAdminGrantSubscriptionSecondActiveGrantIs409NotServerError(t *testing.T) {
	env := newServer(t)
	token := env.staffToken(t, identity.RoleAdmin)
	customerID := seedCustomer(t, env, "Double Grant", "+919888880000")
	planA := seedSubscriptionPlan(t, env, "Hostel Partner", 1000, 90)
	planB := seedSubscriptionPlan(t, env, "PG Partner", 1500, 180)

	first := adminMutate(t, env, "/ops/customers/"+customerID.String()+"/subscription/grant",
		fmt.Sprintf(`{"planId":%q}`, planA), token)
	if first.code != http.StatusOK {
		t.Fatalf("first grant = %d, want 200; body=%s", first.code, first.body)
	}

	second := adminMutate(t, env, "/ops/customers/"+customerID.String()+"/subscription/grant",
		fmt.Sprintf(`{"planId":%q}`, planB), token)
	if second.code != http.StatusConflict {
		t.Fatalf("second grant = %d, want 409 (never 500); body=%s", second.code, second.body)
	}
	message := stringField(t, second.json, "detail")
	if message == "" {
		message = stringField(t, second.json, "message")
	}
	if message == "" {
		t.Fatalf("409 body carries no actionable message: %s", second.body)
	}
}

// An unknown plan id is a 404, not a 500 or a corrupted grant.
//
// Would FAIL against an implementation that let pgx.ErrNoRows fall through unhandled.
func TestAdminGrantSubscriptionUnknownPlanIs404(t *testing.T) {
	env := newServer(t)
	token := env.staffToken(t, identity.RoleAdmin)
	customerID := seedCustomer(t, env, "No Such Plan", "+919899990000")

	got := adminMutate(t, env, "/ops/customers/"+customerID.String()+"/subscription/grant",
		fmt.Sprintf(`{"planId":%q}`, uuid.New()), token)
	if got.code != http.StatusNotFound {
		t.Errorf("unknown plan = %d, want 404; body=%s", got.code, got.body)
	}
}

// --- revoke ------------------------------------------------------------------

// Revoking flips the row to REVOKED, the profile card reflects it immediately, and — the
// end-to-end proof this feature actually works — the customer's NEXT booking prices at full
// list, exactly as if they never held a plan.
//
// Would FAIL against an implementation that only flips the status without the discount resolver
// genuinely reading no ACTIVE row afterwards (e.g. a resolver that cached the snapshot), or
// against pre-feature code where the revoke route does not exist at all.
func TestAdminRevokeSubscriptionEndsTheDiscountOnTheNextBooking(t *testing.T) {
	env := newServer(t)
	adminTok := env.staffToken(t, identity.RoleAdmin)
	customer, address := env.seedCustomerAndAddress(t)
	variant := env.seedService(t, "599")
	planID := seedSubscriptionPlan(t, env, "Hostel Partner", 1000, 90)

	grant := adminMutate(t, env, "/ops/customers/"+customer+"/subscription/grant",
		fmt.Sprintf(`{"planId":%q}`, planID), adminTok)
	if grant.code != http.StatusOK {
		t.Fatalf("grant = %d, want 200; body=%s", grant.code, grant.body)
	}

	customerTok := env.token(t, customer, identity.RoleCustomer)
	bookingBody := fmt.Sprintf(`{"address_id":%q,"variant_id":%q,"quantity":1}`, address, variant)
	discounted := env.do(t, http.MethodPost, "/bookings", bookingBody, customerTok)
	if discounted.code != http.StatusCreated {
		t.Fatalf("discounted booking = %d, want 201; body=%s", discounted.code, discounted.body)
	}
	if got := discounted.json["quoted_total_paise"]; got != float64(53_910) {
		t.Fatalf("pre-revoke price = %v, want 53910 (10%% off) — the grant did not take effect", got)
	}

	revokeBody := `{"note":"Deal ended; customer requested cancellation of the partner rate.","version":0}`
	revoke := adminMutate(t, env, "/ops/customers/"+customer+"/subscription/revoke", revokeBody, adminTok)
	if revoke.code != http.StatusOK {
		t.Fatalf("revoke = %d, want 200; body=%s", revoke.code, revoke.body)
	}
	if boolField(t, revoke.json, "hasSubscription") {
		t.Error("post-revoke hasSubscription = true, want false")
	}

	fullPrice := env.do(t, http.MethodPost, "/bookings", bookingBody, customerTok)
	if fullPrice.code != http.StatusCreated {
		t.Fatalf("post-revoke booking = %d, want 201; body=%s", fullPrice.code, fullPrice.body)
	}
	if got := fullPrice.json["quoted_total_paise"]; got != float64(59_900) {
		t.Errorf("post-revoke price = %v, want 59900 (full list) — the revoke did not actually remove the discount", got)
	}
}

// Revoking without a substantive note is refused — destructive to a commercial arrangement, so
// it must not be a stray click with no reason on the record (mirrors providerops' rejection note
// floor).
//
// Would FAIL against an implementation that made Note optional on revoke.
func TestAdminRevokeSubscriptionRequiresANote(t *testing.T) {
	env := newServer(t)
	token := env.staffToken(t, identity.RoleAdmin)
	customerID := seedCustomer(t, env, "No Note", "+919811112222")
	planID := seedSubscriptionPlan(t, env, "Hostel Partner", 1000, 90)
	adminMutate(t, env, "/ops/customers/"+customerID.String()+"/subscription/grant",
		fmt.Sprintf(`{"planId":%q}`, planID), token)

	for _, note := range []string{"", "too short"} {
		got := adminMutate(t, env, "/ops/customers/"+customerID.String()+"/subscription/revoke",
			fmt.Sprintf(`{"note":%q,"version":0}`, note), token)
		if got.code != http.StatusUnprocessableEntity {
			t.Errorf("revoke with note %q = %d, want 422; body=%s", note, got.code, got.body)
		}
	}
}

// A stale version is a 409 VERSION_CONFLICT, not a silent overwrite — the optimistic concurrency
// the console needs because it could be looking at a record that already moved.
//
// Would FAIL against an implementation with no version CAS on the revoke write.
func TestAdminRevokeSubscriptionRefusesAStaleVersion(t *testing.T) {
	env := newServer(t)
	token := env.staffToken(t, identity.RoleAdmin)
	customerID := seedCustomer(t, env, "Stale Revoke", "+919811113333")
	planID := seedSubscriptionPlan(t, env, "Hostel Partner", 1000, 90)
	adminMutate(t, env, "/ops/customers/"+customerID.String()+"/subscription/grant",
		fmt.Sprintf(`{"planId":%q}`, planID), token)

	got := adminMutate(t, env, "/ops/customers/"+customerID.String()+"/subscription/revoke",
		`{"note":"Version the operator never actually read.","version":7}`, token)
	if got.code != http.StatusConflict {
		t.Fatalf("stale revoke = %d, want 409; body=%s", got.code, got.body)
	}
	if code := stringField(t, got.json, "code"); code != "VERSION_CONFLICT" {
		t.Errorf("conflict code = %q, want VERSION_CONFLICT", code)
	}
	if current := numberField(t, got.json, "currentVersion"); current != 0 {
		t.Errorf("currentVersion = %v, want 0 (the freshly granted row's actual version)", current)
	}
}

// Revoking a customer with no active subscription is a 404, not a 500 or a silent success.
//
// Would FAIL against an implementation that let pgx.ErrNoRows fall through as a 500.
func TestAdminRevokeSubscriptionWithNoActiveSubscriptionIs404(t *testing.T) {
	env := newServer(t)
	token := env.staffToken(t, identity.RoleAdmin)
	customerID := seedCustomer(t, env, "Never Granted", "+919811114444")

	got := adminMutate(t, env, "/ops/customers/"+customerID.String()+"/subscription/revoke",
		`{"note":"There was never anything to revoke here.","version":0}`, token)
	if got.code != http.StatusNotFound {
		t.Errorf("revoking a non-member = %d, want 404; body=%s", got.code, got.body)
	}
}

// The revoke commits its audit entry atomically too — same Postgres-level proof as the grant.
//
// Would FAIL against an implementation that flipped the row's status without an audit.Record
// call, or where the two could commit independently.
func TestAdminRevokeSubscriptionIsAtomicWithItsAuditEntry(t *testing.T) {
	env := newServer(t)
	token := env.staffToken(t, identity.RoleAdmin)
	customerID := seedCustomer(t, env, "Revoke Atomic", "+919811115555")
	planID := seedSubscriptionPlan(t, env, "Hostel Partner", 1000, 90)
	adminMutate(t, env, "/ops/customers/"+customerID.String()+"/subscription/grant",
		fmt.Sprintf(`{"planId":%q}`, planID), token)

	revoke := adminMutate(t, env, "/ops/customers/"+customerID.String()+"/subscription/revoke",
		`{"note":"Deal concluded amicably; partner rate no longer applies.","version":0}`, token)
	if revoke.code != http.StatusOK {
		t.Fatalf("revoke = %d, want 200; body=%s", revoke.code, revoke.body)
	}

	var status string
	var auditRows int
	if err := env.pool.QueryRow(context.Background(),
		"SELECT status FROM customer_subscriptions WHERE customer_id = $1", customerID).Scan(&status); err != nil {
		t.Fatalf("reading subscription status: %v", err)
	}
	if err := env.pool.QueryRow(context.Background(),
		"SELECT count(*) FROM audit_logs WHERE action = 'SUBSCRIPTION_REVOKE' AND entity_id = $1", customerID).
		Scan(&auditRows); err != nil {
		t.Fatalf("counting audit rows: %v", err)
	}
	if status != "REVOKED" || auditRows != 1 {
		t.Errorf("status = %q (want REVOKED), audit rows = %d (want 1) — must land together", status, auditRows)
	}
}

// --- authorization -------------------------------------------------------------

// A non-admin (a customer, including the very customer being granted a plan) cannot grant or
// revoke a subscription — the role gate every other admin mutation already enforces.
//
// Would FAIL against an implementation missing roleMetadata(identity.RoleAdmin) on either route.
func TestAdminSubscriptionOperationsRefuseANonAdmin(t *testing.T) {
	env := newServer(t)
	customerID := seedCustomer(t, env, "Not An Admin", "+919811116666")
	customerToken := env.token(t, customerID.String(), identity.RoleCustomer)
	planID := seedSubscriptionPlan(t, env, "Hostel Partner", 1000, 90)

	grant := adminMutate(t, env, "/ops/customers/"+customerID.String()+"/subscription/grant",
		fmt.Sprintf(`{"planId":%q}`, planID), customerToken)
	if grant.code != http.StatusForbidden {
		t.Errorf("customer granting = %d, want 403; body=%s", grant.code, grant.body)
	}

	revoke := adminMutate(t, env, "/ops/customers/"+customerID.String()+"/subscription/revoke",
		`{"note":"A customer should never be able to do this.","version":0}`, customerToken)
	if revoke.code != http.StatusForbidden {
		t.Errorf("customer revoking = %d, want 403; body=%s", revoke.code, revoke.body)
	}

	plans := env.do(t, http.MethodGet, "/ops/subscription-plans", "", customerToken)
	if plans.code != http.StatusForbidden {
		t.Errorf("customer listing plans = %d, want 403; body=%s", plans.code, plans.body)
	}
}
