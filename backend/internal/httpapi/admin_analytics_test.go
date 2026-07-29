package httpapi_test

import (
	"testing"

	"github.com/google/uuid"

	"github.com/kokkondaBhanuteja/sethu-care/internal/identity"
)

// End-to-end coverage for the admin ANALYTICS summary: that it answers from real aggregates rather
// than a placeholder, that the three breakdowns are shaped as the console reads them, and that the
// period is honoured.

func TestAdminAnalyticsSummaryAnswersFromRealBookings(t *testing.T) {
	env := newServer(t)
	token := env.staffToken(t, identity.RoleAdmin)

	customerID, addressID := env.seedCustomerAndAddress(t)
	// Three bookings inside today's window: two completed, one cancelled. Each gets its own order,
	// because `bookings_one_per_order_idx` holds one visit per purchase in P0/P1.
	for _, state := range []string{"COMPLETED", "COMPLETED", "CANCELLED"} {
		orderID, bookingID := uuid.New(), uuid.New()
		env.exec(t, "INSERT INTO orders (id, customer_id) VALUES ($1, $2)", orderID, uuid.MustParse(customerID))
		env.exec(t, `INSERT INTO bookings (id, order_id, customer_id, address_id, state)
			VALUES ($1, $2, $3, $4, $5)`,
			bookingID, orderID, uuid.MustParse(customerID), uuid.MustParse(addressID), state)
		// The terminal TRANSITION is what the analytics window counts — a booking's state alone
		// says nothing about when it ended.
		env.exec(t, `INSERT INTO booking_events (booking_id, from_state, action, to_state, meta)
			VALUES ($1, 'IN_PROGRESS', 'ADMIN_SEED', $2, $3)`, bookingID, state, cancelMeta(state))
	}

	got := env.do(t, "GET", "/ops/analytics/summary?period=today", "", token)
	if got.code != 200 {
		t.Fatalf("reading analytics: got %d, body %s", got.code, got.body)
	}

	if bookings := numberField(t, got.json, "bookings"); bookings != 3 {
		t.Errorf("bookings: got %v, want 3", bookings)
	}
	// Two completions and one cancellation out of three terminal outcomes.
	assertRoughly(t, got.json, "completionRate", 2.0/3.0)
	assertRoughly(t, got.json, "cancellationRate", 1.0/3.0)
	if period := stringField(t, got.json, "period"); period != "today" {
		t.Errorf("period: got %q, want today", period)
	}

	// Every metric ships a delta, and `isGood` — not the sign — is what the console colours by: a
	// rising cancellation rate is bad news while it is "up".
	delta := objectField(t, got.json, "cancellationDelta")
	if _, present := delta["isGood"]; !present {
		t.Errorf("a delta must carry isGood, got %v", delta)
	}
}

func TestAdminAnalyticsBreakdownsAreShapedAsTheConsoleReadsThem(t *testing.T) {
	env := newServer(t)
	token := env.staffToken(t, identity.RoleAdmin)

	customerID, addressID := env.seedCustomerAndAddress(t)
	orderID, bookingID := uuid.New(), uuid.New()
	env.exec(t, "INSERT INTO orders (id, customer_id) VALUES ($1, $2)", orderID, uuid.MustParse(customerID))
	env.exec(t, `INSERT INTO bookings (id, order_id, customer_id, address_id, state)
		VALUES ($1, $2, $3, $4, 'CANCELLED')`,
		bookingID, orderID, uuid.MustParse(customerID), uuid.MustParse(addressID))
	env.exec(t, `INSERT INTO booking_events (booking_id, from_state, action, to_state, meta)
		VALUES ($1, 'CONFIRMED', 'CANCEL', 'CANCELLED', '{"cancel":{"reason_code":"customer_request"}}')`, bookingID)

	got := env.do(t, "GET", "/ops/analytics/summary?period=week", "", token)
	if got.code != 200 {
		t.Fatalf("reading analytics: got %d, body %s", got.code, got.body)
	}

	// A reason CODE crosses the wire, never prose — the console owns the wording, in three locales.
	reasons := arrayField(t, got.json, "cancellationReasons")
	if len(reasons) == 0 {
		t.Fatalf("want the recorded cancellation reason, got none: %s", got.body)
	}
	first := objectAt(t, reasons, 0, "cancellationReasons")
	if code := stringField(t, first, "reasonCode"); code != "customer_request" {
		t.Errorf("reasonCode: got %q, want customer_request", code)
	}

	// The zone breakdown reads a booking's zone from its address city, so supply and demand share
	// one vocabulary with the provider roster.
	zones := arrayField(t, got.json, "zones")
	if len(zones) == 0 {
		t.Fatalf("want a zone row for the seeded booking, got none: %s", got.body)
	}
	zone := objectAt(t, zones, 0, "zones")
	if name := stringField(t, zone, "zone"); name != "Bengaluru" {
		t.Errorf("zone: got %q, want Bengaluru", name)
	}
	if _, present := zone["health"]; !present {
		t.Errorf("a zone row must carry the server-set health band, got %v", zone)
	}
}

func TestAdminAnalyticsRejectsAnUnknownPeriod(t *testing.T) {
	env := newServer(t)
	token := env.staffToken(t, identity.RoleAdmin)

	// An unknown period is a bad request, not a silent fallback: a console asking for "quarter" and
	// being shown today's numbers under that label would be worse than an error.
	got := env.do(t, "GET", "/ops/analytics/summary?period=quarter", "", token)
	if got.code != 400 {
		t.Errorf("unknown period: got %d, want 400 (body %s)", got.code, got.body)
	}
}

func TestAdminAnalyticsRefusesANonAdmin(t *testing.T) {
	env := newServer(t)
	customerToken := env.staffToken(t, identity.RoleCustomer)

	if got := env.do(t, "GET", "/ops/analytics/summary", "", customerToken); got.code != 403 {
		t.Errorf("analytics as a customer: got %d, want 403 (body %s)", got.code, got.body)
	}
}

// cancelMeta gives the cancelled booking a recorded reason and leaves completions with none, so the
// breakdown has exactly one reason to report.
func cancelMeta(state string) string {
	if state != "CANCELLED" {
		return "{}"
	}
	return `{"cancel":{"reason_code":"customer_request"}}`
}
