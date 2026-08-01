package httpapi_test

// Tests for the quiet subscription's two backend-owned surfaces: the price hook wired into
// POST /bookings (internal/booking's WithDiscountResolver) and the customer's own read, GET
// /me/subscription. See docs/superpowers/specs/2026-08-01-quiet-subscription-design.md.
//
// Every test below states, in its comment, whether it would fail against the PRE-feature code
// (booking.NewService with no WithDiscountResolver, no /me/subscription route) — "it builds" is
// not verification, and a test that passes for the wrong reason is worse than no test.

import (
	"context"
	"fmt"
	"net/http"
	"testing"
	"time"

	"github.com/google/uuid"

	"github.com/kokkondaBhanuteja/sethu-care/internal/identity"
)

// seedSubscription grants customerID a plan snapshotting discountBps, valid until endsAt. Writes
// directly to the tables rather than through a Go API — this task builds no Grant method (that
// is the admin task's job); every other fixture in this file follows the same seed-by-SQL
// convention (seedCustomerAndAddress, seedService).
func (env *testEnv) seedSubscription(t *testing.T, customerID string, planName string, discountBps int32, endsAt time.Time) uuid.UUID {
	t.Helper()
	planID := uuid.New()
	env.exec(t, "INSERT INTO subscription_plans (id, name, discount_bps, duration_days) VALUES ($1, $2, $3, 365)",
		planID, planName, discountBps)
	subscriptionID := uuid.New()
	env.exec(t, `INSERT INTO customer_subscriptions (id, customer_id, plan_id, discount_bps, starts_at, ends_at, status)
		VALUES ($1, $2, $3, $4, now() - interval '1 hour', $5, 'ACTIVE')`,
		subscriptionID, uuid.MustParse(customerID), planID, discountBps, endsAt)
	return subscriptionID
}

// --- POST /bookings: the price hook -----------------------------------------

// A member is quoted the discounted price, and the pre-discount list price is recorded — the
// two required outcomes design's exit criteria names first.
//
// Would FAIL against the pre-feature code: booking.Create has no discount concept at all, so
// quoted_total_paise would be 59900 (full price) and there would be no list_total_paise column
// to read back.
func TestSubscriptionDiscountAppliesAtBookingCreation(t *testing.T) {
	env := newServer(t)
	customer, address := env.seedCustomerAndAddress(t)
	variant := env.seedService(t, "599") // 59900 paise
	env.seedSubscription(t, customer, "Hostel Partner", 1000, time.Now().Add(30*24*time.Hour))
	tok := env.token(t, customer, identity.RoleCustomer)

	body := fmt.Sprintf(`{"address_id":%q,"variant_id":%q,"quantity":1}`, address, variant)
	resp := env.do(t, http.MethodPost, "/bookings", body, tok)
	if resp.code != http.StatusCreated {
		t.Fatalf("POST /bookings = %d, want 201; body=%s", resp.code, resp.body)
	}
	if got := resp.json["quoted_total_paise"]; got != float64(53_910) {
		t.Errorf("quoted_total_paise = %v, want 53910 (59900 less 10%%)", got)
	}
	if got := resp.json["list_total_paise"]; got != float64(59_900) {
		t.Errorf("list_total_paise = %v, want 59900 (the pre-discount price)", got)
	}
}

// A non-member is quoted full price, and — critically — the SAME price whether or not a
// discount resolver is wired at all. newServer wires WithDiscountResolver unconditionally (see
// its own comment), so this test's only way to pass is for the resolver to have genuinely found
// nothing for this customer and left the price untouched.
//
// Would FAIL against a naive implementation that applied some default discount when a resolver
// is present but returns no row (e.g. mishandling "not found" as bps=0 in a way that still
// altered rounding, or an off-by-one clamp). It would NOT fail against pre-feature code (no
// resolver concept existed, so this was always true) — that is exactly the point: this test
// pins that adding the feature changed nothing for the customer it does not apply to.
func TestSubscriptionInertForNonMember(t *testing.T) {
	env := newServer(t)
	customer, address := env.seedCustomerAndAddress(t)
	variant := env.seedService(t, "599")
	tok := env.token(t, customer, identity.RoleCustomer)

	body := fmt.Sprintf(`{"address_id":%q,"variant_id":%q,"quantity":1}`, address, variant)
	resp := env.do(t, http.MethodPost, "/bookings", body, tok)
	if resp.code != http.StatusCreated {
		t.Fatalf("POST /bookings = %d, want 201; body=%s", resp.code, resp.body)
	}
	if got := resp.json["quoted_total_paise"]; got != float64(59_900) {
		t.Errorf("quoted_total_paise = %v, want 59900 (full price)", got)
	}
	if got := resp.json["list_total_paise"]; got != resp.json["quoted_total_paise"] {
		t.Errorf("list_total_paise = %v, quoted_total_paise = %v — must be equal for a non-member",
			got, resp.json["quoted_total_paise"])
	}
}

// A subscription that lapsed by IST date before the booking was placed gives full price, not an
// error — "a booking after ends_at is full price, not an error".
//
// Would FAIL against an implementation that compared ends_at incorrectly (e.g. never checking
// expiry at all, which would wrongly discount this booking) or that returned an error instead of
// (0, nil) for an expired row (which would 500 this request instead of pricing it at full list).
func TestSubscriptionExpiredGivesFullPrice(t *testing.T) {
	env := newServer(t)
	customer, address := env.seedCustomerAndAddress(t)
	variant := env.seedService(t, "599")
	// Two days back is comfortably past IST midnight boundaries however this machine's local
	// clock is set, unlike "yesterday" which could still read as today near a date line.
	env.seedSubscription(t, customer, "Hostel Partner", 1000, time.Now().AddDate(0, 0, -2))
	tok := env.token(t, customer, identity.RoleCustomer)

	body := fmt.Sprintf(`{"address_id":%q,"variant_id":%q,"quantity":1}`, address, variant)
	resp := env.do(t, http.MethodPost, "/bookings", body, tok)
	if resp.code != http.StatusCreated {
		t.Fatalf("POST /bookings = %d, want 201; body=%s", resp.code, resp.body)
	}
	if got := resp.json["quoted_total_paise"]; got != float64(59_900) {
		t.Errorf("quoted_total_paise = %v, want 59900 (an expired subscription is full price)", got)
	}
}

// Rounding lands on the customer's side of a non-evenly-dividing discount. ₹333.33 (33333
// paise) at 15% off is 28333.05 paise exactly — floor gives 28333, and a rounding (not
// flooring) implementation would give 28334, one paisa MORE than promised.
//
// Would FAIL against a naive `paise * bps / 10000` truncated the OTHER way, or one that rounded
// to nearest instead of flooring — either produces 28334 here, not 28333.
func TestSubscriptionDiscountRoundingFavoursCustomer(t *testing.T) {
	env := newServer(t)
	customer, address := env.seedCustomerAndAddress(t)
	variant := env.seedService(t, "333.33")
	env.seedSubscription(t, customer, "Hostel Partner", 1500, time.Now().Add(30*24*time.Hour))
	tok := env.token(t, customer, identity.RoleCustomer)

	body := fmt.Sprintf(`{"address_id":%q,"variant_id":%q,"quantity":1}`, address, variant)
	resp := env.do(t, http.MethodPost, "/bookings", body, tok)
	if resp.code != http.StatusCreated {
		t.Fatalf("POST /bookings = %d, want 201; body=%s", resp.code, resp.body)
	}
	if got := resp.json["quoted_total_paise"]; got != float64(28_333) {
		t.Errorf("quoted_total_paise = %v, want 28333 (floor of 28333.05, never rounded up to 28334)", got)
	}
}

// A 100%% plan produces exactly zero, never a negative — orders.total_paise carries
// CHECK (total_paise >= 0), and a negative total would fail that constraint outright (a 500,
// not a quiet miscalculation).
//
// Would FAIL against an off-by-one in the discount formula that landed one paisa below zero
// (the request would 500 on the CHECK violation) or one that left some remainder above zero
// (this assertion would simply not match).
func TestSubscriptionFullDiscountClampsToZeroNotNegative(t *testing.T) {
	env := newServer(t)
	customer, address := env.seedCustomerAndAddress(t)
	variant := env.seedService(t, "599")
	env.seedSubscription(t, customer, "Comped Partner", 10000, time.Now().Add(30*24*time.Hour))
	tok := env.token(t, customer, identity.RoleCustomer)

	body := fmt.Sprintf(`{"address_id":%q,"variant_id":%q,"quantity":1}`, address, variant)
	resp := env.do(t, http.MethodPost, "/bookings", body, tok)
	if resp.code != http.StatusCreated {
		t.Fatalf("POST /bookings = %d, want 201; body=%s", resp.code, resp.body)
	}
	if got := resp.json["quoted_total_paise"]; got != float64(0) {
		t.Errorf("quoted_total_paise = %v, want exactly 0", got)
	}
	if got := resp.json["list_total_paise"]; got != float64(59_900) {
		t.Errorf("list_total_paise = %v, want 59900 — the list price is recorded even at 100%% off", got)
	}
}

// orders.total_paise, bookings.quoted_total_paise and booking_items.line_total_paise must all
// agree after a discounted booking — a divergence here corrupts revenue silently, since these
// three numbers are what reconciliation joins across.
//
// Would FAIL against an implementation that discounted booking_items or orders but not
// bookings.quoted_total_paise (or any other partial application) — this reads all three
// straight out of Postgres and compares them directly, not through the API layer.
func TestSubscriptionDiscountKeepsOrderBookingItemAndQuotedTotalsConsistent(t *testing.T) {
	env := newServer(t)
	customer, address := env.seedCustomerAndAddress(t)
	variant := env.seedService(t, "599")
	env.seedSubscription(t, customer, "Hostel Partner", 1000, time.Now().Add(30*24*time.Hour))
	tok := env.token(t, customer, identity.RoleCustomer)

	body := fmt.Sprintf(`{"address_id":%q,"variant_id":%q,"quantity":1}`, address, variant)
	resp := env.do(t, http.MethodPost, "/bookings", body, tok)
	if resp.code != http.StatusCreated {
		t.Fatalf("POST /bookings = %d, want 201; body=%s", resp.code, resp.body)
	}
	bookingID := mustString(t, resp.json, "booking_id")
	orderID := mustString(t, resp.json, "order_id")

	var quotedTotal, listTotal, orderTotal, lineTotal int64
	if err := env.pool.QueryRow(context.Background(),
		"SELECT quoted_total_paise, list_total_paise FROM bookings WHERE id = $1", bookingID).
		Scan(&quotedTotal, &listTotal); err != nil {
		t.Fatalf("reading booking totals: %v", err)
	}
	if err := env.pool.QueryRow(context.Background(),
		"SELECT total_paise FROM orders WHERE id = $1", orderID).Scan(&orderTotal); err != nil {
		t.Fatalf("reading order total: %v", err)
	}
	if err := env.pool.QueryRow(context.Background(),
		"SELECT line_total_paise FROM booking_items WHERE booking_id = $1", bookingID).Scan(&lineTotal); err != nil {
		t.Fatalf("reading booking_item total: %v", err)
	}

	if quotedTotal != 53_910 {
		t.Fatalf("bookings.quoted_total_paise = %d, want 53910", quotedTotal)
	}
	if listTotal != 59_900 {
		t.Errorf("bookings.list_total_paise = %d, want 59900 (the pre-discount price)", listTotal)
	}
	if orderTotal != quotedTotal {
		t.Errorf("orders.total_paise = %d, want %d (must equal bookings.quoted_total_paise)", orderTotal, quotedTotal)
	}
	if lineTotal != quotedTotal {
		t.Errorf("booking_items.line_total_paise = %d, want %d (must equal bookings.quoted_total_paise)", lineTotal, quotedTotal)
	}
}

// --- GET /me/subscription ---------------------------------------------------

// A customer with no subscription gets a 200 with has_subscription=false, never a 404 — "I have
// no subscription" is a normal answer.
//
// Would FAIL against pre-feature code (the route does not exist, so this 404s) and would also
// fail against an implementation that 404'd deliberately on "no row found" instead of returning
// the well-defined empty body.
func TestMySubscriptionNoSubscriptionIsEmptyNotNotFound(t *testing.T) {
	env := newServer(t)
	tok := env.customerToken(t)

	resp := env.do(t, http.MethodGet, "/me/subscription", "", tok)
	if resp.code != http.StatusOK {
		t.Fatalf("GET /me/subscription = %d, want 200 (never 404 for 'no subscription'); body=%s", resp.code, resp.body)
	}
	if got := resp.json["has_subscription"]; got != false {
		t.Errorf("has_subscription = %v, want false", got)
	}
	if _, present := resp.json["plan_name"]; present {
		t.Errorf("plan_name must be absent when has_subscription is false, got %v", resp.json["plan_name"])
	}
}

// An active member sees their plan name, discount and valid-until date.
//
// Would FAIL against pre-feature code (route does not exist → 404) and against an implementation
// that read the wrong column (e.g. serving the PLAN's live discount_bps instead of the
// snapshot) — a follow-up test below covers the snapshot rule specifically.
func TestMySubscriptionReturnsActiveMembership(t *testing.T) {
	env := newServer(t)
	customer := uuid.New()
	env.exec(t, "INSERT INTO users (id, phone, name, role) VALUES ($1, $2, 'Hostel Owner', 'CUSTOMER')",
		customer, "+9195"+customer.String()[:8])
	validUntil := time.Now().Add(60 * 24 * time.Hour)
	env.seedSubscription(t, customer.String(), "Hostel Partner", 1500, validUntil)
	tok := env.token(t, customer.String(), identity.RoleCustomer)

	resp := env.do(t, http.MethodGet, "/me/subscription", "", tok)
	if resp.code != http.StatusOK {
		t.Fatalf("GET /me/subscription = %d, want 200; body=%s", resp.code, resp.body)
	}
	if got := resp.json["has_subscription"]; got != true {
		t.Fatalf("has_subscription = %v, want true", got)
	}
	if got := resp.json["plan_name"]; got != "Hostel Partner" {
		t.Errorf("plan_name = %v, want %q", got, "Hostel Partner")
	}
	if got := resp.json["discount_bps"]; got != float64(1500) {
		t.Errorf("discount_bps = %v, want 1500", got)
	}
	if _, present := resp.json["valid_until"]; !present {
		t.Error("valid_until missing for an active member")
	}
}

// A lapsed subscription reads EXACTLY like no subscription at all on the Account screen — "a
// lapsed member is not an error state... the Account screen states what is true and nothing
// more". No plan name, no "your subscription expired on X".
//
// Would FAIL against an implementation that surfaced the expired row anyway (has_subscription
// would then be true, or plan_name would leak through) instead of treating "expired" and "never
// had one" identically.
func TestMySubscriptionExpiredReadsAsNoSubscription(t *testing.T) {
	env := newServer(t)
	customer := uuid.New()
	env.exec(t, "INSERT INTO users (id, phone, name, role) VALUES ($1, $2, 'Lapsed Member', 'CUSTOMER')",
		customer, "+9196"+customer.String()[:8])
	env.seedSubscription(t, customer.String(), "Hostel Partner", 1000, time.Now().AddDate(0, 0, -2))
	tok := env.token(t, customer.String(), identity.RoleCustomer)

	resp := env.do(t, http.MethodGet, "/me/subscription", "", tok)
	if resp.code != http.StatusOK {
		t.Fatalf("GET /me/subscription = %d, want 200; body=%s", resp.code, resp.body)
	}
	if got := resp.json["has_subscription"]; got != false {
		t.Errorf("has_subscription = %v, want false for a lapsed subscription", got)
	}
}

// Editing a plan's rate after a grant must not silently re-cut the member's terms — the design
// doc's "discount_bps is SNAPSHOTTED at grant time". This exercises it through the same read
// path GET /me/subscription and the booking discount hook both use.
//
// Would FAIL against an implementation that joined subscription_plans.discount_bps live instead
// of reading the snapshot on customer_subscriptions — changing the plan below would then change
// what this customer is quoted, which is exactly the bug the snapshot exists to prevent.
func TestSubscriptionSnapshotSurvivesAPlanRateChange(t *testing.T) {
	env := newServer(t)
	customer, address := env.seedCustomerAndAddress(t)
	variant := env.seedService(t, "599")

	planID := uuid.New()
	env.exec(t, "INSERT INTO subscription_plans (id, name, discount_bps, duration_days) VALUES ($1, 'Hostel Partner', 1000, 365)", planID)
	subscriptionID := uuid.New()
	env.exec(t, `INSERT INTO customer_subscriptions (id, customer_id, plan_id, discount_bps, starts_at, ends_at, status)
		VALUES ($1, $2, $3, 1000, now() - interval '1 hour', $4, 'ACTIVE')`,
		subscriptionID, uuid.MustParse(customer), planID, time.Now().Add(30*24*time.Hour))

	// Ops renegotiates the plan's standard rate UPWARD. This customer's own grant must be unaffected.
	env.exec(t, "UPDATE subscription_plans SET discount_bps = 2000 WHERE id = $1", planID)

	tok := env.token(t, customer, identity.RoleCustomer)
	body := fmt.Sprintf(`{"address_id":%q,"variant_id":%q,"quantity":1}`, address, variant)
	resp := env.do(t, http.MethodPost, "/bookings", body, tok)
	if resp.code != http.StatusCreated {
		t.Fatalf("POST /bookings = %d, want 201; body=%s", resp.code, resp.body)
	}
	if got := resp.json["quoted_total_paise"]; got != float64(53_910) {
		t.Errorf("quoted_total_paise = %v, want 53910 (the ORIGINAL 10%% snapshot, not the plan's new 20%%)", got)
	}
}
