package joblink_test

import (
	"context"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/kokkondaBhanuteja/sethu-care/internal/booking"
	"github.com/kokkondaBhanuteja/sethu-care/internal/identity"
	"github.com/kokkondaBhanuteja/sethu-care/internal/joblink"
	"github.com/kokkondaBhanuteja/sethu-care/internal/storage/storagetest"
)

const migrationsDir = "../../db/migrations"

func TestIssueAndResolve(t *testing.T) {
	pool := storagetest.NewPool(t, migrationsDir)
	ctx := context.Background()
	bookingService := booking.NewService(pool)

	bookingID, technicianID := seedAssignedBooking(t, pool, bookingService)
	service := joblink.NewService(pool, joblink.DefaultTTL)

	token, gotTechnician, issued, err := service.IssueIfAbsent(ctx, bookingID)
	if err != nil {
		t.Fatalf("IssueIfAbsent: %v", err)
	}
	if !issued {
		t.Fatal("expected a link to be issued")
	}
	if gotTechnician != technicianID {
		t.Errorf("issued for %v, want %v", gotTechnician, technicianID)
	}
	if !joblink.IsJobToken(token) {
		t.Errorf("token %q is not tagged as a job token", token)
	}

	grant, err := service.Resolve(ctx, token)
	if err != nil {
		t.Fatalf("Resolve: %v", err)
	}
	if grant.BookingID != bookingID || grant.TechnicianID != technicianID {
		t.Errorf("grant = %+v, want booking %v technician %v", grant, bookingID, technicianID)
	}
}

// The outbox delivers at least once. A redelivered booking.assigned must not mint a second token
// or send a second SMS — a technician receiving two texts reads it as two jobs.
func TestIssueIsIdempotent(t *testing.T) {
	pool := storagetest.NewPool(t, migrationsDir)
	ctx := context.Background()
	bookingService := booking.NewService(pool)

	bookingID, _ := seedAssignedBooking(t, pool, bookingService)
	service := joblink.NewService(pool, joblink.DefaultTTL)

	if _, _, issued, err := service.IssueIfAbsent(ctx, bookingID); err != nil || !issued {
		t.Fatalf("first issue: issued=%v err=%v", issued, err)
	}
	token, _, issued, err := service.IssueIfAbsent(ctx, bookingID)
	if err != nil {
		t.Fatalf("second issue: %v", err)
	}
	if issued {
		t.Error("second issue minted a new link; a redelivery must be a no-op")
	}
	if token != "" {
		t.Error("second issue returned a token; there is nothing to send")
	}
}

// The security property the whole design leans on: reassigning the job kills the previous
// technician's link instantly, with no revoke call anywhere in the reassignment path.
func TestReassignmentKillsTheOldLink(t *testing.T) {
	pool := storagetest.NewPool(t, migrationsDir)
	ctx := context.Background()
	bookingService := booking.NewService(pool)

	bookingID, _ := seedAssignedBooking(t, pool, bookingService)
	service := joblink.NewService(pool, joblink.DefaultTTL)

	token, _, _, err := service.IssueIfAbsent(ctx, bookingID)
	if err != nil {
		t.Fatalf("issuing: %v", err)
	}
	if _, err := service.Resolve(ctx, token); err != nil {
		t.Fatalf("link should resolve before reassignment: %v", err)
	}

	// ESCALATE takes the job off this technician — the transition nulls technician_id.
	if _, err := bookingService.Apply(ctx, bookingID, booking.ActionEscalate, booking.TransitionInput{
		Actor: nil, ActorRole: identity.RoleAdmin,
	}); err != nil {
		t.Fatalf("escalating: %v", err)
	}

	if _, err := service.Resolve(ctx, token); err == nil {
		t.Error("the old technician's link still resolves after the job left them")
	}
}

// And once someone else holds the job, issuing mints a fresh link rather than colliding with the
// one-live-per-booking index.
func TestReissueAfterReassignment(t *testing.T) {
	pool := storagetest.NewPool(t, migrationsDir)
	ctx := context.Background()
	bookingService := booking.NewService(pool)

	bookingID, _ := seedAssignedBooking(t, pool, bookingService)
	service := joblink.NewService(pool, joblink.DefaultTTL)

	firstToken, _, _, err := service.IssueIfAbsent(ctx, bookingID)
	if err != nil {
		t.Fatalf("first issue: %v", err)
	}

	if _, err := bookingService.Apply(ctx, bookingID, booking.ActionEscalate, booking.TransitionInput{
		Actor: nil, ActorRole: identity.RoleAdmin,
	}); err != nil {
		t.Fatalf("escalating: %v", err)
	}
	second := seedTechnician(t, pool, "Second")
	if _, err := bookingService.Apply(ctx, bookingID, booking.ActionAssign, booking.TransitionInput{
		Actor: nil, ActorRole: identity.RoleAdmin, AssignTechnician: &second,
	}); err != nil {
		t.Fatalf("reassigning: %v", err)
	}

	secondToken, gotTechnician, issued, err := service.IssueIfAbsent(ctx, bookingID)
	if err != nil {
		t.Fatalf("reissue: %v", err)
	}
	if !issued || gotTechnician != second {
		t.Fatalf("reissue = (issued %v, technician %v), want (true, %v)", issued, gotTechnician, second)
	}
	if secondToken == firstToken {
		t.Error("reissue returned the same token")
	}
	if _, err := service.Resolve(ctx, firstToken); err == nil {
		t.Error("the superseded token still resolves")
	}
	if _, err := service.Resolve(ctx, secondToken); err != nil {
		t.Errorf("the new technician's token does not resolve: %v", err)
	}
}

func TestResolveRefusesJunk(t *testing.T) {
	pool := storagetest.NewPool(t, migrationsDir)
	ctx := context.Background()
	service := joblink.NewService(pool, joblink.DefaultTTL)

	for name, token := range map[string]string{
		"empty":     "",
		"untagged":  "abcdef0123456789",
		"tag only":  joblink.TokenPrefix,
		"unknown":   joblink.TokenPrefix + "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
		"a jwt":     "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ4In0.sig",
		"sql-ish":   joblink.TokenPrefix + "' OR 1=1 --",
		"very long": joblink.TokenPrefix + string(make([]byte, 5000)),
	} {
		if _, err := service.Resolve(ctx, token); err == nil {
			t.Errorf("%s resolved; want refusal", name)
		}
	}
}

// A link past its backstop expiry stops working even though the job is otherwise fine.
func TestResolveRefusesAnExpiredLink(t *testing.T) {
	pool := storagetest.NewPool(t, migrationsDir)
	ctx := context.Background()
	bookingService := booking.NewService(pool)

	bookingID, _ := seedAssignedBooking(t, pool, bookingService)
	service := joblink.NewService(pool, joblink.DefaultTTL)

	token, _, _, err := service.IssueIfAbsent(ctx, bookingID)
	if err != nil {
		t.Fatalf("issuing: %v", err)
	}

	// Age the row rather than construct the service with a negative TTL: NewService clamps a
	// non-positive TTL to the default, and rightly so — a misconfigured zero must not mean every
	// link is born dead. job_links has no append-only trigger, so the row can simply be moved.
	exec(t, pool, "UPDATE job_links SET expires_at = now() - interval '1 hour' WHERE booking_id = $1", bookingID)

	if _, err := service.Resolve(ctx, token); err == nil {
		t.Error("an expired link resolved")
	}
}

// ---------------------------------------------------------------------------

func seedAssignedBooking(t *testing.T, pool *pgxpool.Pool, bookingService *booking.Service) (uuid.UUID, uuid.UUID) {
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
	exec(t, pool, "INSERT INTO services (id, category_id, name, slug) VALUES ($1, $2, 'AC Service', $3)",
		serviceID, categoryID, "svc-"+serviceID.String()[:8])
	exec(t, pool, "INSERT INTO service_variants (id, service_id, name, base_price_paise) VALUES ($1, $2, 'Standard', 59900)",
		variantID, serviceID)

	created, err := bookingService.Create(ctx, booking.CreateInput{
		CustomerID: customerID, AddressID: addressID, VariantID: variantID, Quantity: 1,
	})
	if err != nil {
		t.Fatalf("creating booking: %v", err)
	}
	technicianID := seedTechnician(t, pool, "Asha")
	for _, step := range []struct {
		action booking.Action
		tech   *uuid.UUID
	}{
		{booking.ActionConfirm, nil},
		{booking.ActionSearch, nil},
		{booking.ActionAssign, &technicianID},
	} {
		in := booking.TransitionInput{Actor: nil, ActorRole: identity.RoleAdmin}
		if step.tech != nil {
			in.AssignTechnician = step.tech
		}
		if _, err := bookingService.Apply(ctx, created.BookingID, step.action, in); err != nil {
			t.Fatalf("driving %s: %v", step.action, err)
		}
	}
	return created.BookingID, technicianID
}

func seedTechnician(t *testing.T, pool *pgxpool.Pool, name string) uuid.UUID {
	t.Helper()
	technicianID := uuid.New()
	exec(t, pool, "INSERT INTO users (id, phone, name, role) VALUES ($1, $2, $3, 'TECHNICIAN')",
		technicianID, "+9193"+technicianID.String()[:8], name)
	exec(t, pool, `INSERT INTO technicians (user_id, city, is_online, shift_start_minute, shift_end_minute, max_concurrent_jobs)
		VALUES ($1, 'Bengaluru', true, 0, 1440, 3)`, technicianID)
	return technicianID
}

func exec(t *testing.T, pool *pgxpool.Pool, sql string, args ...any) {
	t.Helper()
	if _, err := pool.Exec(context.Background(), sql, args...); err != nil {
		t.Fatalf("seed exec: %v\n  %s", err, sql)
	}
}
