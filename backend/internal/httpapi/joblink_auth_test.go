package httpapi_test

import (
	"fmt"
	"net/http"
	"testing"

	"github.com/google/uuid"

	"github.com/kokkondaBhanuteja/sethu-care/internal/identity"
)

// Job-link authentication, and specifically its blast radius.
//
// The design resolves a technician's SMS token into an ordinary technician identity, which is what
// lets transitionBooking and the photo endpoints work unchanged. The danger in that move is that
// the synthesized identity also satisfies every OTHER route gated only on RoleTechnician — and two
// of those, /me/jobs and /me/location, carry no booking id to scope against. Whoever held one SMS
// link could have listed every other job that technician holds, with the customers' names, phones
// and addresses, and overwritten their live location.
//
// So eligibility is an explicit allowlist and everything else is refused. These tests exist to
// keep it that way: the first two prove the token works where it should, the rest prove it is
// inert everywhere else.

func TestJobLinkDrivesItsOwnBooking(t *testing.T) {
	env := newServer(t)
	fixture := seedJobLinkFixture(t, env)

	// The job reads back through the self-scoped endpoint, which needs no booking id because the
	// link already names one.
	got := env.do(t, http.MethodGet, "/jobs/link", "", fixture.token)
	if got.code != http.StatusOK {
		t.Fatalf("reading the job: got %d, body %s", got.code, got.body)
	}
	if id := mustString(t, got.json, "booking_id"); id != fixture.bookingID {
		t.Errorf("booking_id = %q, want %q", id, fixture.bookingID)
	}

	// And it can drive the job forward.
	depart := env.do(t, http.MethodPost, "/bookings/"+fixture.bookingID+"/transitions",
		`{"action":"DEPART"}`, fixture.token)
	if depart.code != http.StatusOK {
		t.Fatalf("departing: got %d, body %s", depart.code, depart.body)
	}
	if state := mustString(t, depart.json, "state"); state != "EN_ROUTE" {
		t.Errorf("state = %q, want EN_ROUTE", state)
	}
}

// THE ONE THAT MATTERS. A job link must not reach a technician-role route that has no booking to
// scope against — those leak or corrupt data belonging to the technician's OTHER customers.
func TestJobLinkCannotReachUnscopedTechnicianRoutes(t *testing.T) {
	env := newServer(t)
	fixture := seedJobLinkFixture(t, env)

	for _, route := range []struct {
		name, method, path, body string
	}{
		{"list every job this technician holds", http.MethodGet, "/me/jobs", ""},
		{"overwrite the technician's live location", http.MethodPost, "/me/location", `{"lat":12.9,"lng":77.6}`},
		{"list the technician's own bookings", http.MethodGet, "/me/bookings", ""},
	} {
		got := env.do(t, route.method, route.path, route.body, fixture.token)
		if got.code != http.StatusUnauthorized {
			t.Errorf("%s (%s %s): got %d, want 401 — a job link must not reach this; body=%s",
				route.name, route.method, route.path, got.code, got.body)
		}
	}
}

// A link is scoped to ONE booking. Pointing it at a different booking is refused even though the
// operation itself is job-link eligible.
func TestJobLinkCannotDriveAnotherBooking(t *testing.T) {
	env := newServer(t)
	first := seedJobLinkFixture(t, env)
	second := seedJobLinkFixture(t, env)

	got := env.do(t, http.MethodPost, "/bookings/"+second.bookingID+"/transitions",
		`{"action":"DEPART"}`, first.token)
	if got.code != http.StatusForbidden {
		t.Errorf("driving another booking: got %d, want 403; body=%s", got.code, got.body)
	}
}

// A session token has no grant, so the self-scoped endpoint has no job to name for it. The
// technician's own list endpoint is /me/jobs.
func TestSessionTokenCannotUseTheJobLinkEndpoint(t *testing.T) {
	env := newServer(t)
	technicianToken := env.staffToken(t, identity.RoleTechnician)

	if got := env.do(t, http.MethodGet, "/jobs/link", "", technicianToken); got.code != http.StatusUnauthorized {
		t.Errorf("session token on /jobs/link: got %d, want 401; body=%s", got.code, got.body)
	}
}

// ---------------------------------------------------------------------------

type jobLinkFixture struct {
	bookingID    string
	technicianID uuid.UUID
	token        string
}

// seedJobLinkFixture drives a booking to ASSIGNED and mints the technician's link for it.
func seedJobLinkFixture(t *testing.T, env *testEnv) jobLinkFixture {
	t.Helper()

	customer, address := env.seedCustomerAndAddress(t)
	variant := env.seedService(t, "599")
	customerToken := env.token(t, customer, identity.RoleCustomer)
	adminToken := env.staffToken(t, identity.RoleAdmin)

	body := fmt.Sprintf(`{"address_id":%q,"variant_id":%q,"quantity":1}`, address, variant)
	bookingID := mustString(t, env.do(t, http.MethodPost, "/bookings", body, customerToken).json, "booking_id")

	technicianID := uuid.New()
	env.exec(t, "INSERT INTO users (id, phone, name, role) VALUES ($1, $2, 'Tech', 'TECHNICIAN')",
		technicianID, "+9195"+technicianID.String()[:8])
	env.exec(t, `INSERT INTO technicians (user_id, city, is_online, shift_start_minute, shift_end_minute, max_concurrent_jobs)
		VALUES ($1, 'Bengaluru', true, 0, 1440, 3)`, technicianID)

	for _, step := range []string{
		`{"action":"CONFIRM"}`,
		`{"action":"SEARCH"}`,
		fmt.Sprintf(`{"action":"ASSIGN","technician_id":%q}`, technicianID),
	} {
		if got := env.do(t, http.MethodPost, "/bookings/"+bookingID+"/transitions", step, adminToken); got.code != http.StatusOK {
			t.Fatalf("driving %s: got %d, body %s", step, got.code, got.body)
		}
	}

	token, _, _, err := env.jobLinks.IssueIfAbsent(t.Context(), uuid.MustParse(bookingID))
	if err != nil {
		t.Fatalf("issuing job link: %v", err)
	}
	return jobLinkFixture{bookingID: bookingID, technicianID: technicianID, token: token}
}
