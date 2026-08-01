package dispatch_test

import (
	"context"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/kokkondaBhanuteja/sethu-care/internal/booking"
	"github.com/kokkondaBhanuteja/sethu-care/internal/dispatch"
	"github.com/kokkondaBhanuteja/sethu-care/internal/identity"
	"github.com/kokkondaBhanuteja/sethu-care/internal/storage/storagetest"
)

const migrationsDir = "../../db/migrations"

// The happy path: a booking sitting in SEARCHING gets a technician, with no operator involved.
// This is the whole reason the package exists — before it, SEARCHING was a terminal state in
// practice, because nothing moved a booking out of it.
func TestTickAssignsAWaitingBooking(t *testing.T) {
	pool := storagetest.NewPool(t, migrationsDir)
	ctx := context.Background()
	bookingService := booking.NewService(pool)

	bookingID := seedSearchingBooking(t, pool, bookingService)
	technicianID := seedEligibleTechnician(t, pool, "Asha")

	worker := dispatch.New(pool, bookingService, testOptions(), nil)
	assigned, failed, err := worker.Tick(ctx)
	if err != nil {
		t.Fatalf("Tick: %v", err)
	}
	if assigned != 1 || failed != 0 {
		t.Fatalf("Tick = (assigned %d, failed %d), want (1, 0)", assigned, failed)
	}

	assertState(t, pool, bookingID, "ASSIGNED")

	var got *uuid.UUID
	if err := pool.QueryRow(ctx, "SELECT technician_id FROM bookings WHERE id=$1", bookingID).Scan(&got); err != nil {
		t.Fatal(err)
	}
	if got == nil || *got != technicianID {
		t.Errorf("assigned technician = %v, want %v", got, technicianID)
	}
}

// A second tick must not re-assign a booking that is already ASSIGNED. The worker runs every few
// seconds forever, so anything it does twice, it does thousands of times a day.
func TestTickIsIdempotent(t *testing.T) {
	pool := storagetest.NewPool(t, migrationsDir)
	ctx := context.Background()
	bookingService := booking.NewService(pool)

	seedSearchingBooking(t, pool, bookingService)
	seedEligibleTechnician(t, pool, "Asha")

	worker := dispatch.New(pool, bookingService, testOptions(), nil)
	if _, _, err := worker.Tick(ctx); err != nil {
		t.Fatalf("first Tick: %v", err)
	}
	assigned, failed, err := worker.Tick(ctx)
	if err != nil {
		t.Fatalf("second Tick: %v", err)
	}
	if assigned != 0 || failed != 0 {
		t.Errorf("second Tick = (assigned %d, failed %d), want (0, 0)", assigned, failed)
	}
}

// Eligibility is not advisory. An admin who suspends a technician expects dispatch to stop giving
// them work — if the worker read the rescue console's candidate list instead of the strict one,
// this booking would be assigned to a suspended technician and nobody would notice.
func TestTickRefusesASuspendedTechnician(t *testing.T) {
	pool := storagetest.NewPool(t, migrationsDir)
	ctx := context.Background()
	bookingService := booking.NewService(pool)

	bookingID := seedSearchingBooking(t, pool, bookingService)
	technicianID := seedEligibleTechnician(t, pool, "Suspended")
	exec(t, pool, `INSERT INTO provider_admin_states (technician_id, standing, reason_code, suspended_until)
		VALUES ($1, 'SUSPENDED', 'policy_violation', now() + interval '3 days')`, technicianID)

	worker := dispatch.New(pool, bookingService, testOptions(), nil)
	assigned, _, err := worker.Tick(ctx)
	if err != nil {
		t.Fatalf("Tick: %v", err)
	}
	if assigned != 0 {
		t.Errorf("assigned %d bookings to a suspended technician, want 0", assigned)
	}
	assertState(t, pool, bookingID, "SEARCHING")
}

// With nobody eligible, the booking waits — and once it has waited past the timeout it FAILS
// rather than spinning forever. ROADMAP §5.3: an early honest "we can't" beats six hours of
// "finding your technician…".
func TestTickFailsAfterTheTimeout(t *testing.T) {
	pool := storagetest.NewPool(t, migrationsDir)
	ctx := context.Background()
	bookingService := booking.NewService(pool)

	bookingID := seedSearchingBooking(t, pool, bookingService)
	// No technician seeded at all — nobody can take this job.

	// The booking is aged by shrinking the timeout rather than by back-dating the event:
	// booking_events is APPEND-ONLY (a trigger rejects UPDATE outright), and inserting an older
	// row would not help either, since the worker reads max(created_at). A zero timeout means
	// any elapsed time counts as expired, which exercises exactly the branch under test.
	opts := testOptions()
	opts.Timeout = 0

	worker := dispatch.New(pool, bookingService, opts, nil)
	assigned, failed, err := worker.Tick(ctx)
	if err != nil {
		t.Fatalf("Tick: %v", err)
	}
	if assigned != 0 || failed != 1 {
		t.Fatalf("Tick = (assigned %d, failed %d), want (0, 1)", assigned, failed)
	}
	assertState(t, pool, bookingID, "FAILED")
}

// Before the timeout, a booking with no candidates is left alone. Failing early would mint a
// goodwill credit and tell a customer we gave up while a technician was still finishing a job.
func TestTickWaitsBeforeTheTimeout(t *testing.T) {
	pool := storagetest.NewPool(t, migrationsDir)
	ctx := context.Background()
	bookingService := booking.NewService(pool)

	bookingID := seedSearchingBooking(t, pool, bookingService)

	worker := dispatch.New(pool, bookingService, testOptions(), nil)
	assigned, failed, err := worker.Tick(ctx)
	if err != nil {
		t.Fatalf("Tick: %v", err)
	}
	if assigned != 0 || failed != 0 {
		t.Errorf("Tick = (assigned %d, failed %d), want (0, 0)", assigned, failed)
	}
	assertState(t, pool, bookingID, "SEARCHING")
}

// One technician, two waiting bookings, one tick. The technician must take exactly one — their
// max_concurrent_jobs is 1, and the in-tick claim is what stops the worker offering the same
// person to every booking in the batch.
func TestTickClaimsATechnicianOnlyOncePerPass(t *testing.T) {
	pool := storagetest.NewPool(t, migrationsDir)
	ctx := context.Background()
	bookingService := booking.NewService(pool)

	seedSearchingBooking(t, pool, bookingService)
	seedSearchingBooking(t, pool, bookingService)
	seedEligibleTechnician(t, pool, "Only One")

	worker := dispatch.New(pool, bookingService, testOptions(), nil)
	assigned, _, err := worker.Tick(ctx)
	if err != nil {
		t.Fatalf("Tick: %v", err)
	}
	if assigned != 1 {
		t.Errorf("assigned %d, want 1 — one technician cannot take two jobs in one pass", assigned)
	}
}

// ---------------------------------------------------------------------------
// A MANUAL-assignment booking (the Installation category today; the appliance store's
// auto-created delivery-and-install booking as of slice C3) must NEVER be picked up by the
// automated worker — ROADMAP §4.5/ROADMAP.md:147: "product delivery + installation is MANUAL
// assignment... an admin sees the order and assigns." FAILS against the code as it stood before
// this test (and the ListSearchingBookingsForDispatch fix it verifies): with no assignment_mode
// filter, this booking would be auto-assigned exactly like an AUTO one, in direct contradiction
// of "not auto-dispatched" — a real, pre-existing gap this slice's review caught, not a
// hypothetical one, since the seed's Installation services (TV/AC install) were ALREADY MANUAL
// and already reachable through this exact path.
// ---------------------------------------------------------------------------
func TestTickDoesNotAssignAManualAssignmentBooking(t *testing.T) {
	pool := storagetest.NewPool(t, migrationsDir)
	ctx := context.Background()
	bookingService := booking.NewService(pool)

	bookingID := seedSearchingBookingWithMode(t, pool, bookingService, "MANUAL")
	seedEligibleTechnician(t, pool, "Asha")

	worker := dispatch.New(pool, bookingService, testOptions(), nil)
	assigned, failed, err := worker.Tick(ctx)
	if err != nil {
		t.Fatalf("Tick: %v", err)
	}
	if assigned != 0 || failed != 0 {
		t.Fatalf("Tick on a MANUAL booking = (assigned %d, failed %d), want (0, 0) — MANUAL is never auto-dispatched", assigned, failed)
	}
	assertState(t, pool, bookingID, "SEARCHING")

	var technicianID *uuid.UUID
	if err := pool.QueryRow(ctx, "SELECT technician_id FROM bookings WHERE id=$1", bookingID).Scan(&technicianID); err != nil {
		t.Fatal(err)
	}
	if technicianID != nil {
		t.Errorf("technician_id = %v, want NULL — a MANUAL booking must wait for a human to assign it", *technicianID)
	}
}

func testOptions() dispatch.Options {
	opts := dispatch.DefaultOptions()
	opts.Timeout = 10 * time.Minute
	return opts
}

// seedSearchingBooking creates a booking and drives it to SEARCHING the way the system does:
// CONFIRM as the customer, then SEARCH as the system. Driving it rather than INSERTing the state
// means the booking_events row the worker reads its clock from actually exists.
func seedSearchingBooking(t *testing.T, pool *pgxpool.Pool, bookingService *booking.Service) uuid.UUID {
	t.Helper()
	return seedSearchingBookingWithMode(t, pool, bookingService, "AUTO")
}

// seedSearchingBookingWithMode is seedSearchingBooking with the underlying service's
// assignment_mode as a parameter, so a MANUAL-mode booking can be driven into SEARCHING the same
// legitimate way (CONFIRM then SEARCH) to prove the worker leaves it alone once it gets there.
func seedSearchingBookingWithMode(t *testing.T, pool *pgxpool.Pool, bookingService *booking.Service, assignmentMode string) uuid.UUID {
	t.Helper()
	ctx := context.Background()

	customerID := uuid.New()
	exec(t, pool, "INSERT INTO users (id, phone, name, role) VALUES ($1, $2, 'Ravi', 'CUSTOMER')",
		customerID, "+9190"+customerID.String()[:8])
	addressID := uuid.New()
	exec(t, pool, `INSERT INTO addresses (id, user_id, line1, city, pincode, geog)
		VALUES ($1, $2, '1 Rd', 'Bengaluru', '560001', ST_MakePoint(77.59,12.97)::geography)`, addressID, customerID)
	categoryID, serviceID, variantID := uuid.New(), uuid.New(), uuid.New()
	exec(t, pool, "INSERT INTO categories (id, name, slug) VALUES ($1, 'AC', $2)", categoryID, "ac-"+categoryID.String()[:8])
	exec(t, pool, "INSERT INTO services (id, category_id, name, slug, assignment_mode) VALUES ($1, $2, 'AC Service', $3, $4)",
		serviceID, categoryID, "svc-"+serviceID.String()[:8], assignmentMode)
	exec(t, pool, "INSERT INTO service_variants (id, service_id, name, base_price_paise) VALUES ($1, $2, 'Standard', 59900)",
		variantID, serviceID)

	created, err := bookingService.Create(ctx, booking.CreateInput{
		CustomerID: customerID, AddressID: addressID, VariantID: variantID, Quantity: 1,
	})
	if err != nil {
		t.Fatalf("creating booking: %v", err)
	}
	if _, err := bookingService.Apply(ctx, created.BookingID, booking.ActionConfirm, booking.TransitionInput{
		Actor: &customerID, ActorRole: identity.RoleCustomer,
	}); err != nil {
		t.Fatalf("confirming: %v", err)
	}
	if _, err := bookingService.Apply(ctx, created.BookingID, booking.ActionSearch, booking.TransitionInput{
		Actor: nil, ActorRole: identity.RoleAdmin,
	}); err != nil {
		t.Fatalf("searching: %v", err)
	}
	return created.BookingID
}

// seedEligibleTechnician creates a technician who passes every gate in ListDispatchCandidates:
// same city, online, not on leave, a round-the-clock shift so the wall clock cannot fail the
// test, and capacity for one job.
func seedEligibleTechnician(t *testing.T, pool *pgxpool.Pool, name string) uuid.UUID {
	t.Helper()
	technicianID := uuid.New()
	exec(t, pool, "INSERT INTO users (id, phone, name, role) VALUES ($1, $2, $3, 'TECHNICIAN')",
		technicianID, "+9193"+technicianID.String()[:8], name)
	exec(t, pool, `INSERT INTO technicians (user_id, city, is_online, shift_start_minute, shift_end_minute, max_concurrent_jobs)
		VALUES ($1, 'Bengaluru', true, 0, 1440, 1)`, technicianID)
	return technicianID
}

func assertState(t *testing.T, pool *pgxpool.Pool, bookingID uuid.UUID, want string) {
	t.Helper()
	var state string
	if err := pool.QueryRow(context.Background(), "SELECT state FROM bookings WHERE id=$1", bookingID).Scan(&state); err != nil {
		t.Fatal(err)
	}
	if state != want {
		t.Errorf("booking state = %s, want %s", state, want)
	}
}

func exec(t *testing.T, pool *pgxpool.Pool, sql string, args ...any) {
	t.Helper()
	if _, err := pool.Exec(context.Background(), sql, args...); err != nil {
		t.Fatalf("seed exec: %v\n  %s", err, sql)
	}
}
