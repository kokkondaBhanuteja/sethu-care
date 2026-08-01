package app_test

import (
	"context"
	"io"
	"log/slog"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/kokkondaBhanuteja/sethu-care/internal/alert"
	"github.com/kokkondaBhanuteja/sethu-care/internal/app"
	"github.com/kokkondaBhanuteja/sethu-care/internal/booking"
	"github.com/kokkondaBhanuteja/sethu-care/internal/identity"
	"github.com/kokkondaBhanuteja/sethu-care/internal/ledger"
	"github.com/kokkondaBhanuteja/sethu-care/internal/money"
	"github.com/kokkondaBhanuteja/sethu-care/internal/notifications"
	"github.com/kokkondaBhanuteja/sethu-care/internal/ops"
	"github.com/kokkondaBhanuteja/sethu-care/internal/outbox"
	"github.com/kokkondaBhanuteja/sethu-care/internal/push"
	"github.com/kokkondaBhanuteja/sethu-care/internal/storage/storagetest"
	"github.com/kokkondaBhanuteja/sethu-care/internal/verification"
)

const migrationsDir = "../../db/migrations"

// recordedSend is one call the fake Sender observed, kept alongside the token so a test can
// assert on the notification content (not merely that "something" was sent).
type recordedSend struct {
	token        string
	notification push.Notification
}

// recordingSender is a push.Sender fake that remembers every call. Used through a real
// push.Service (not a hand-rolled stand-in for the consumer), so these tests exercise the actual
// production wiring in app.RegisterConsumers.
type recordingSender struct {
	sends []recordedSend
}

func (sender *recordingSender) Send(_ context.Context, token string, notification push.Notification) error {
	sender.sends = append(sender.sends, recordedSend{token: token, notification: notification})
	return nil
}

// An auto-assigned booking notifies its technician by PUSH — the SMS + job-link path this
// replaced is untouched: ConsumerDeps no longer even carries a JobLinks field (nothing mints a new
// job link any more, see that struct's own comment), so there is nothing left to leave nil here. If
// the assignment consumer had not actually been swapped, nothing at all would fire and
// sender.sends would stay empty.
func TestBookingAssignedNotifiesTechnicianByPush(t *testing.T) {
	pool := storagetest.NewPool(t, migrationsDir)
	ctx := context.Background()
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))

	bookingService := booking.NewService(pool)
	opsService := ops.New(pool, bookingService)
	sender := &recordingSender{}
	pushService := push.NewService(pool, sender, logger)

	worker := newWorker(pool, app.ConsumerDeps{
		Notifications: notifications.NewService(pool, notifications.NewLogSender(logger), logger),
		Ops:           opsService,
		Verification:  verification.NewService(pool),
		Ledger:        ledger.NewService(pool),
		Identity:      identity.NewService(pool),
		Alert:         alert.NewService(pool),
		FailedCredit:  money.FromPaise(0),
		Logger:        logger,
		Push:          pushService,
	})

	bookingID, customerID := seedConfirmableBooking(t, pool, bookingService)
	technicianID := seedTechnician(t, pool)
	const deviceToken = "test-device-token"
	exec(t, pool, "INSERT INTO device_tokens (user_id, platform, token) VALUES ($1, 'android', $2)",
		technicianID, deviceToken)

	// CONFIRM -> auto-search (booking.confirmed consumer) drains it to SEARCHING.
	if _, err := bookingService.Apply(ctx, bookingID, booking.ActionConfirm, booking.TransitionInput{
		Actor: &customerID, ActorRole: identity.RoleCustomer,
	}); err != nil {
		t.Fatalf("CONFIRM: %v", err)
	}
	if _, err := worker.Poll(ctx); err != nil {
		t.Fatalf("Poll (confirm): %v", err)
	}
	assertBookingState(t, pool, bookingID, "SEARCHING")

	adminID := uuid.New()
	exec(t, pool, "INSERT INTO users (id, phone, name, role) VALUES ($1, $2, 'Admin', 'ADMIN')", adminID, "+9199"+adminID.String()[:8])
	if _, err := opsService.Assign(ctx, bookingID, technicianID, adminID); err != nil {
		t.Fatalf("Assign: %v", err)
	}

	if _, err := worker.Poll(ctx); err != nil {
		t.Fatalf("Poll (assign): %v", err)
	}

	if len(sender.sends) != 1 {
		t.Fatalf("sends = %d, want 1: %+v", len(sender.sends), sender.sends)
	}
	got := sender.sends[0]
	if got.token != deviceToken {
		t.Errorf("token = %q, want %q", got.token, deviceToken)
	}
	if got.notification.BookingID != bookingID {
		t.Errorf("notification.BookingID = %s, want %s", got.notification.BookingID, bookingID)
	}
	if got.notification.Title == "" {
		t.Error("notification.Title is empty")
	}

	// The retired SMS + job-link path must not have been touched.
	var jobLinkRows int
	if err := pool.QueryRow(ctx, "SELECT count(*) FROM job_links WHERE booking_id=$1", bookingID).Scan(&jobLinkRows); err != nil {
		t.Fatal(err)
	}
	if jobLinkRows != 0 {
		t.Errorf("job_links rows = %d, want 0 (assignment must not mint a break-glass link on its own)", jobLinkRows)
	}
	var jobLinkNotifications int
	if err := pool.QueryRow(ctx,
		"SELECT count(*) FROM notification_log WHERE booking_id=$1 AND event_type='technician.job_link'", bookingID).
		Scan(&jobLinkNotifications); err != nil {
		t.Fatal(err)
	}
	if jobLinkNotifications != 0 {
		t.Errorf("technician.job_link notifications = %d, want 0 (assignment now goes by push, not SMS)", jobLinkNotifications)
	}
}

// A booking.assigned redelivered (or arriving late) for a booking that has since lost its
// technician must not fail the consumer — there is nothing left to notify. This exercises
// ops.TechnicianForBooking's ErrNoTechnician swallow at the app-wiring level, not just inside
// internal/ops: if the swallow were removed, Poll would record a delivery failure here.
func TestBookingAssignedWithNoTechnicianIsANoOp(t *testing.T) {
	pool := storagetest.NewPool(t, migrationsDir)
	ctx := context.Background()
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))

	bookingService := booking.NewService(pool)
	opsService := ops.New(pool, bookingService)
	sender := &recordingSender{}
	pushService := push.NewService(pool, sender, logger)

	worker := newWorker(pool, app.ConsumerDeps{
		Notifications: notifications.NewService(pool, notifications.NewLogSender(logger), logger),
		Ops:           opsService,
		Verification:  verification.NewService(pool),
		Ledger:        ledger.NewService(pool),
		Identity:      identity.NewService(pool),
		Alert:         alert.NewService(pool),
		FailedCredit:  money.FromPaise(0),
		Logger:        logger,
		Push:          pushService,
	})

	bookingID, _ := seedConfirmableBooking(t, pool, bookingService)
	// Drain the booking.created event Create() published, so the batch below holds only the one
	// stray event this test cares about.
	if _, err := worker.Poll(ctx); err != nil {
		t.Fatalf("Poll (drain created): %v", err)
	}
	sender.sends = nil

	// Left in DRAFT — nobody is assigned. A stray/duplicate booking.assigned event referencing it
	// (the redelivery scenario the comment in consumers.go describes) must resolve to "nothing to
	// do", not an error.
	exec(t, pool, "INSERT INTO outbox (aggregate_type, aggregate_id, event_type, payload) VALUES ('booking', $1, 'booking.assigned', '{}')", bookingID)

	delivered, err := worker.Poll(ctx)
	if err != nil {
		t.Fatalf("Poll: %v", err)
	}
	if delivered != 1 {
		t.Errorf("delivered = %d, want 1 (a swallowed ErrNoTechnician still counts as handled)", delivered)
	}
	if len(sender.sends) != 0 {
		t.Errorf("sends = %v, want none — there is no technician to notify", sender.sends)
	}
}

// deps.Push == nil is what the test harnesses and the spec generator rely on (see
// app.ConsumerDeps' doc comment) — the consumer must not panic when push is not wired up.
func TestBookingAssignedWithNilPushDoesNotPanic(t *testing.T) {
	pool := storagetest.NewPool(t, migrationsDir)
	ctx := context.Background()
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))

	bookingService := booking.NewService(pool)
	opsService := ops.New(pool, bookingService)

	worker := newWorker(pool, app.ConsumerDeps{
		Notifications: notifications.NewService(pool, notifications.NewLogSender(logger), logger),
		Ops:           opsService,
		Verification:  verification.NewService(pool),
		Ledger:        ledger.NewService(pool),
		Identity:      identity.NewService(pool),
		Alert:         alert.NewService(pool),
		FailedCredit:  money.FromPaise(0),
		Logger:        logger,
		Push:          nil,
	})

	bookingID, customerID := seedConfirmableBooking(t, pool, bookingService)
	technicianID := seedTechnician(t, pool)

	if _, err := bookingService.Apply(ctx, bookingID, booking.ActionConfirm, booking.TransitionInput{
		Actor: &customerID, ActorRole: identity.RoleCustomer,
	}); err != nil {
		t.Fatalf("CONFIRM: %v", err)
	}
	if _, err := worker.Poll(ctx); err != nil {
		t.Fatalf("Poll (confirm): %v", err)
	}

	adminID := uuid.New()
	exec(t, pool, "INSERT INTO users (id, phone, name, role) VALUES ($1, $2, 'Admin', 'ADMIN')", adminID, "+9199"+adminID.String()[:8])
	if _, err := opsService.Assign(ctx, bookingID, technicianID, adminID); err != nil {
		t.Fatalf("Assign: %v", err)
	}

	if _, err := worker.Poll(ctx); err != nil {
		t.Fatalf("Poll (assign) with nil Push: %v", err)
	}
}

// A customer with a registered device gets booking.assigned by PUSH, through the real production
// wiring: app.NewCustomerPushSender adapting the SAME *push.Service the technician assignment
// consumer uses (device_tokens is role-agnostic — one registry, one Service, in main.go too). This
// fails against the pre-feature code two ways: app.NewCustomerPushSender does not exist, and even
// stubbed in, notifications.NewService would need WithPushSender wired to do anything but SMS.
func TestBookingAssignedNotifiesCustomerByPushWhenDeviceRegistered(t *testing.T) {
	pool := storagetest.NewPool(t, migrationsDir)
	ctx := context.Background()
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))

	bookingService := booking.NewService(pool)
	opsService := ops.New(pool, bookingService)
	sender := &recordingSender{}
	pushService := push.NewService(pool, sender, logger)
	notificationService := notifications.NewService(pool, notifications.NewLogSender(logger), logger,
		notifications.WithPushSender(app.NewCustomerPushSender(pushService)))

	worker := newWorker(pool, app.ConsumerDeps{
		Notifications: notificationService,
		Ops:           opsService,
		Verification:  verification.NewService(pool),
		Ledger:        ledger.NewService(pool),
		Identity:      identity.NewService(pool),
		Alert:         alert.NewService(pool),
		FailedCredit:  money.FromPaise(0),
		Logger:        logger,
		Push:          pushService,
	})

	bookingID, customerID := seedConfirmableBooking(t, pool, bookingService)
	technicianID := seedTechnician(t, pool)
	const customerDeviceToken = "customer-device-token"
	exec(t, pool, "INSERT INTO device_tokens (user_id, platform, token) VALUES ($1, 'ios', $2)",
		customerID, customerDeviceToken)

	if _, err := bookingService.Apply(ctx, bookingID, booking.ActionConfirm, booking.TransitionInput{
		Actor: &customerID, ActorRole: identity.RoleCustomer,
	}); err != nil {
		t.Fatalf("CONFIRM: %v", err)
	}
	if _, err := worker.Poll(ctx); err != nil {
		t.Fatalf("Poll (confirm): %v", err)
	}

	adminID := uuid.New()
	exec(t, pool, "INSERT INTO users (id, phone, name, role) VALUES ($1, $2, 'Admin', 'ADMIN')", adminID, "+9199"+adminID.String()[:8])
	if _, err := opsService.Assign(ctx, bookingID, technicianID, adminID); err != nil {
		t.Fatalf("Assign: %v", err)
	}
	if _, err := worker.Poll(ctx); err != nil {
		t.Fatalf("Poll (assign): %v", err)
	}

	// The technician also gets a push for the same event (their own assignment banner, unrelated
	// consumer) — assert on the customer's device specifically so the two are not conflated.
	found := false
	for _, send := range sender.sends {
		if send.token == customerDeviceToken {
			found = true
		}
	}
	if !found {
		t.Fatalf("customer device %q never received a push; sends=%+v", customerDeviceToken, sender.sends)
	}

	var channel string
	if err := pool.QueryRow(ctx,
		`SELECT channel FROM notification_log WHERE booking_id=$1 AND event_type='booking.assigned' AND recipient_id=$2`,
		bookingID, customerID).Scan(&channel); err != nil {
		t.Fatal(err)
	}
	if channel != "PUSH" {
		t.Errorf("customer notification channel = %q, want PUSH", channel)
	}
}

// The same wiring, but the customer never registered a device — the channel-selection rule must
// fall back to SMS rather than leave them silent. This is what a naive "push if configured" (rather
// than "push if it actually delivers") implementation would get wrong.
func TestBookingAssignedNotifiesCustomerBySMSWithNoDeviceRegistered(t *testing.T) {
	pool := storagetest.NewPool(t, migrationsDir)
	ctx := context.Background()
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))

	bookingService := booking.NewService(pool)
	opsService := ops.New(pool, bookingService)
	sender := &recordingSender{}
	pushService := push.NewService(pool, sender, logger)
	notificationService := notifications.NewService(pool, notifications.NewLogSender(logger), logger,
		notifications.WithPushSender(app.NewCustomerPushSender(pushService)))

	worker := newWorker(pool, app.ConsumerDeps{
		Notifications: notificationService,
		Ops:           opsService,
		Verification:  verification.NewService(pool),
		Ledger:        ledger.NewService(pool),
		Identity:      identity.NewService(pool),
		Alert:         alert.NewService(pool),
		FailedCredit:  money.FromPaise(0),
		Logger:        logger,
		Push:          pushService,
	})

	bookingID, customerID := seedConfirmableBooking(t, pool, bookingService)
	technicianID := seedTechnician(t, pool) // no device_tokens row for the technician either

	if _, err := bookingService.Apply(ctx, bookingID, booking.ActionConfirm, booking.TransitionInput{
		Actor: &customerID, ActorRole: identity.RoleCustomer,
	}); err != nil {
		t.Fatalf("CONFIRM: %v", err)
	}
	if _, err := worker.Poll(ctx); err != nil {
		t.Fatalf("Poll (confirm): %v", err)
	}

	adminID := uuid.New()
	exec(t, pool, "INSERT INTO users (id, phone, name, role) VALUES ($1, $2, 'Admin', 'ADMIN')", adminID, "+9199"+adminID.String()[:8])
	if _, err := opsService.Assign(ctx, bookingID, technicianID, adminID); err != nil {
		t.Fatalf("Assign: %v", err)
	}
	if _, err := worker.Poll(ctx); err != nil {
		t.Fatalf("Poll (assign): %v", err)
	}

	var channel string
	if err := pool.QueryRow(ctx,
		`SELECT channel FROM notification_log WHERE booking_id=$1 AND event_type='booking.assigned' AND recipient_id=$2`,
		bookingID, customerID).Scan(&channel); err != nil {
		t.Fatal(err)
	}
	if channel != "SMS" {
		t.Errorf("customer notification channel = %q, want SMS (no device registered)", channel)
	}
}

// ---------------------------------------------------------------------------

func newWorker(pool *pgxpool.Pool, deps app.ConsumerDeps) *outbox.Worker {
	dispatcher := outbox.NewDispatcher()
	app.RegisterConsumers(dispatcher, deps)
	return outbox.NewWorker(pool, dispatcher)
}

func seedConfirmableBooking(t *testing.T, pool *pgxpool.Pool, bookingService *booking.Service) (bookingID, customerID uuid.UUID) {
	t.Helper()
	ctx := context.Background()

	customerID = uuid.New()
	exec(t, pool, "INSERT INTO users (id, phone, name, role) VALUES ($1, $2, 'Ravi', 'CUSTOMER')", customerID, "+9190"+customerID.String()[:8])
	addressID := uuid.New()
	exec(t, pool, `INSERT INTO addresses (id, user_id, line1, city, pincode, geog)
		VALUES ($1, $2, '1 Rd', 'Bengaluru', '560001', ST_MakePoint(77.59,12.97)::geography)`, addressID, customerID)
	categoryID, serviceID, variantID := uuid.New(), uuid.New(), uuid.New()
	exec(t, pool, "INSERT INTO categories (id, name, slug) VALUES ($1, 'AC', 'ac')", categoryID)
	exec(t, pool, "INSERT INTO services (id, category_id, name, slug) VALUES ($1, $2, 'AC Service', 'ac-svc')", serviceID, categoryID)
	exec(t, pool, "INSERT INTO service_variants (id, service_id, name, base_price_paise) VALUES ($1, $2, 'Standard', 59900)", variantID, serviceID)

	created, err := bookingService.Create(ctx, booking.CreateInput{
		CustomerID: customerID, AddressID: addressID, VariantID: variantID, Quantity: 1,
	})
	if err != nil {
		t.Fatalf("Create booking: %v", err)
	}
	return created.BookingID, customerID
}

func seedTechnician(t *testing.T, pool *pgxpool.Pool) uuid.UUID {
	t.Helper()
	technicianID := uuid.New()
	exec(t, pool, "INSERT INTO users (id, phone, name, role) VALUES ($1, $2, 'Asha', 'TECHNICIAN')", technicianID, "+9191"+technicianID.String()[:8])
	exec(t, pool, "INSERT INTO technicians (user_id, city) VALUES ($1, 'Bengaluru')", technicianID)
	return technicianID
}

func assertBookingState(t *testing.T, pool *pgxpool.Pool, bookingID uuid.UUID, want string) {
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
