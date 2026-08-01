package notifications_test

import (
	"context"
	"errors"
	"io"
	"log/slog"
	"strings"
	"sync"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/kokkondaBhanuteja/sethu-care/internal/notifications"
	"github.com/kokkondaBhanuteja/sethu-care/internal/storage/storagetest"
)

const migrationsDir = "../../db/migrations"

// recordingSender is a test Sender that captures every dispatched message so a test can assert
// what actually left through the delivery port.
type recordingSender struct {
	mu   sync.Mutex
	sent []notifications.Outbound
}

func (sender *recordingSender) Send(ctx context.Context, message notifications.Outbound) error {
	sender.mu.Lock()
	defer sender.mu.Unlock()
	sender.sent = append(sender.sent, message)
	return nil
}

func (sender *recordingSender) messages() []notifications.Outbound {
	sender.mu.Lock()
	defer sender.mu.Unlock()
	return append([]notifications.Outbound(nil), sender.sent...)
}

// An event with a customer-facing message records exactly one notification; a redelivery
// records nothing (the unique index makes it idempotent); an event with no message records
// nothing at all.
func TestNotifyRecordsOncePerBookingEvent(t *testing.T) {
	pool := storagetest.NewPool(t, migrationsDir)
	ctx := context.Background()
	sender := &recordingSender{}
	service := notifications.NewService(pool, sender, discardLogger())

	customerID, bookingID := seedBooking(t, pool)

	// A customer-facing event.
	if err := service.Notify(ctx, "booking.assigned", bookingID); err != nil {
		t.Fatalf("Notify: %v", err)
	}
	// Redelivery — must not duplicate.
	if err := service.Notify(ctx, "booking.assigned", bookingID); err != nil {
		t.Fatalf("redelivered Notify: %v", err)
	}
	assertNotificationCount(t, pool, bookingID, "booking.assigned", 1)
	// It also left through the delivery port exactly once, to the customer's phone.
	if dispatched := sender.messages(); len(dispatched) != 1 {
		t.Errorf("dispatched %d messages, want 1 (no resend on redelivery)", len(dispatched))
	}

	// A different event -> its own notification.
	if err := service.Notify(ctx, "booking.completed", bookingID); err != nil {
		t.Fatalf("Notify completed: %v", err)
	}
	assertNotificationCount(t, pool, bookingID, "booking.completed", 1)

	// An event with no customer message -> nothing recorded.
	if err := service.Notify(ctx, "booking.created", bookingID); err != nil {
		t.Fatalf("Notify created: %v", err)
	}
	assertNotificationCount(t, pool, bookingID, "booking.created", 0)

	// The recipient is the customer.
	var recipient uuid.UUID
	if err := pool.QueryRow(ctx,
		"SELECT recipient_id FROM notification_log WHERE booking_id=$1 AND event_type='booking.assigned'", bookingID).
		Scan(&recipient); err != nil {
		t.Fatal(err)
	}
	if recipient != customerID {
		t.Errorf("recipient = %s, want the customer %s", recipient, customerID)
	}
}

// SendJobCode texts the plaintext OTP straight through the delivery port to the customer, and
// deliberately does NOT persist it to notification_log (an audit log is not a credential store).
func TestSendJobCodeDeliversWithoutLogging(t *testing.T) {
	pool := storagetest.NewPool(t, migrationsDir)
	ctx := context.Background()
	sender := &recordingSender{}
	service := notifications.NewService(pool, sender, discardLogger())

	_, bookingID := seedBooking(t, pool)

	if err := service.SendJobCode(ctx, bookingID, "START", "123456"); err != nil {
		t.Fatalf("SendJobCode: %v", err)
	}
	dispatched := sender.messages()
	if len(dispatched) != 1 {
		t.Fatalf("dispatched %d messages, want 1", len(dispatched))
	}
	if !strings.Contains(dispatched[0].Body, "123456") {
		t.Errorf("body %q does not carry the code", dispatched[0].Body)
	}
	if dispatched[0].EventType != "otp.START" {
		t.Errorf("event type = %q, want otp.START", dispatched[0].EventType)
	}
	// The plaintext code must never be written to the durable log.
	var logged int
	if err := pool.QueryRow(ctx,
		"SELECT count(*) FROM notification_log WHERE booking_id=$1 AND body LIKE '%123456%'", bookingID).
		Scan(&logged); err != nil {
		t.Fatal(err)
	}
	if logged != 0 {
		t.Errorf("OTP code persisted to notification_log %d time(s), want 0", logged)
	}
}

// ---------------------------------------------------------------------------
// Channel selection: push vs. SMS, never both.
//
// These tests exercise notifications.WithPushSender, which does not exist until the customer push
// feature is wired in — so every test in this section fails to even COMPILE against the
// pre-feature code, let alone pass. That is deliberate: it is the strongest possible signal that
// these are testing the new behavior, not a coincidental pass.

// stubPushSender is a fake notifications.PushSender: it hands the test full control over what
// "the customer has a registered device and it worked" means, without a real device_tokens table.
type stubPushSender struct {
	mu        sync.Mutex
	delivered bool
	err       error
	calls     []notifications.PushNotification
}

func (stub *stubPushSender) NotifyUserIfRegistered(_ context.Context, _ uuid.UUID, notification notifications.PushNotification) (bool, error) {
	stub.mu.Lock()
	defer stub.mu.Unlock()
	stub.calls = append(stub.calls, notification)
	return stub.delivered, stub.err
}

func (stub *stubPushSender) callCount() int {
	stub.mu.Lock()
	defer stub.mu.Unlock()
	return len(stub.calls)
}

// A customer with a live registered device gets the push, and ONLY the push — the SMS sender must
// see nothing, or the customer would be charged an SMS and pinged twice for the same event.
func TestNotifyPrefersPushWhenDeviceDelivers(t *testing.T) {
	pool := storagetest.NewPool(t, migrationsDir)
	ctx := context.Background()
	sms := &recordingSender{}
	push := &stubPushSender{delivered: true}
	service := notifications.NewService(pool, sms, discardLogger(), notifications.WithPushSender(push))

	_, bookingID := seedBooking(t, pool)

	if err := service.Notify(ctx, "booking.assigned", bookingID); err != nil {
		t.Fatalf("Notify: %v", err)
	}
	if len(sms.messages()) != 0 {
		t.Errorf("SMS sent %d message(s) alongside a delivered push, want 0 (double notify)", len(sms.messages()))
	}
	if push.callCount() != 1 {
		t.Fatalf("push called %d time(s), want 1", push.callCount())
	}
	assertNotificationChannel(t, pool, bookingID, "booking.assigned", "PUSH")
}

// No registered device: push is not even attempted... no — push IS attempted (that's how the
// service learns there's no device), but it must report "not delivered", and the customer must
// still get the SMS that has always been the floor.
func TestNotifyFallsBackToSMSWhenNoDeviceRegistered(t *testing.T) {
	pool := storagetest.NewPool(t, migrationsDir)
	ctx := context.Background()
	sms := &recordingSender{}
	push := &stubPushSender{delivered: false}
	service := notifications.NewService(pool, sms, discardLogger(), notifications.WithPushSender(push))

	_, bookingID := seedBooking(t, pool)

	if err := service.Notify(ctx, "booking.assigned", bookingID); err != nil {
		t.Fatalf("Notify: %v", err)
	}
	if len(sms.messages()) != 1 {
		t.Fatalf("SMS sent %d message(s), want exactly 1 — the customer must not be left silent", len(sms.messages()))
	}
	assertNotificationChannel(t, pool, bookingID, "booking.assigned", "SMS")
}

// The customer DID register a device, but every one of them failed — a stale token, or the push
// transport down for a moment. This is the case a naive implementation would leave the customer
// with NOTHING: it must fall back to SMS exactly as the no-device case does, not treat
// delivered=false,err=nil as "done".
func TestNotifyFallsBackToSMSWhenPushDeliveryFails(t *testing.T) {
	pool := storagetest.NewPool(t, migrationsDir)
	ctx := context.Background()
	sms := &recordingSender{}
	push := &stubPushSender{delivered: false} // mirrors push.NotifyUserIfRegistered's contract:
	// "every device failed" and "no device" are reported identically (delivered=false, err=nil).
	service := notifications.NewService(pool, sms, discardLogger(), notifications.WithPushSender(push))

	_, bookingID := seedBooking(t, pool)

	if err := service.Notify(ctx, "booking.assigned", bookingID); err != nil {
		t.Fatalf("Notify: %v", err)
	}
	if len(sms.messages()) != 1 {
		t.Fatalf("SMS sent %d message(s), want exactly 1 — a failed push must not silence the customer", len(sms.messages()))
	}
}

// A real infrastructure error (the push side could not even determine device state) must not be
// swallowed into "just send SMS" — it has to surface so the outbox retries the whole event,
// otherwise a transient DB blip on the push side would silently downgrade every customer to SMS
// forever with nobody the wiser.
func TestNotifySurfacesAHardPushError(t *testing.T) {
	pool := storagetest.NewPool(t, migrationsDir)
	ctx := context.Background()
	sms := &recordingSender{}
	push := &stubPushSender{err: errors.New("device_tokens: connection refused")}
	service := notifications.NewService(pool, sms, discardLogger(), notifications.WithPushSender(push))

	_, bookingID := seedBooking(t, pool)

	if err := service.Notify(ctx, "booking.assigned", bookingID); err == nil {
		t.Fatal("Notify returned nil for a hard push error, want an error so the outbox retries")
	}
	if len(sms.messages()) != 0 {
		t.Errorf("SMS sent %d message(s) after a hard push error, want 0 (no compensating send inside a failed call)", len(sms.messages()))
	}
	assertNotificationCount(t, pool, bookingID, "booking.assigned", 0)
}

// An event with no template at all (not push-worthy by construction, since it is never SMS-worthy
// either) must not even reach the push sender.
func TestNotifyEventWithNoTemplateNeverCallsPush(t *testing.T) {
	pool := storagetest.NewPool(t, migrationsDir)
	ctx := context.Background()
	sms := &recordingSender{}
	push := &stubPushSender{delivered: true}
	service := notifications.NewService(pool, sms, discardLogger(), notifications.WithPushSender(push))

	_, bookingID := seedBooking(t, pool)

	if err := service.Notify(ctx, "booking.created", bookingID); err != nil {
		t.Fatalf("Notify: %v", err)
	}
	if push.callCount() != 0 {
		t.Errorf("push called %d time(s) for a templateless event, want 0", push.callCount())
	}
}

// booking.completed is deliberately excluded from pushWorthyEvents (the customer is standing with
// the technician when it fires) — it must stay SMS-only even with a push sender configured and
// devices available, proving the push-worthy set is a real allowlist and not "push whenever
// possible".
func TestNotifyNonPushWorthyEventStaysSMSOnly(t *testing.T) {
	pool := storagetest.NewPool(t, migrationsDir)
	ctx := context.Background()
	sms := &recordingSender{}
	push := &stubPushSender{delivered: true}
	service := notifications.NewService(pool, sms, discardLogger(), notifications.WithPushSender(push))

	_, bookingID := seedBooking(t, pool)

	if err := service.Notify(ctx, "booking.completed", bookingID); err != nil {
		t.Fatalf("Notify: %v", err)
	}
	if push.callCount() != 0 {
		t.Errorf("push called %d time(s) for booking.completed, want 0 — it is not push-worthy", push.callCount())
	}
	if len(sms.messages()) != 1 {
		t.Fatalf("SMS sent %d message(s), want 1", len(sms.messages()))
	}
	assertNotificationChannel(t, pool, bookingID, "booking.completed", "SMS")
}

// Without WithPushSender at all (nil push field — every environment before this feature, and any
// deployment that has not configured FCM), behavior must be byte-for-byte what it was before: SMS
// for every event with a template, exactly as TestNotifyRecordsOncePerBookingEvent already pins.
func TestNotifyWithNoPushSenderConfiguredStaysSMSOnly(t *testing.T) {
	pool := storagetest.NewPool(t, migrationsDir)
	ctx := context.Background()
	sms := &recordingSender{}
	service := notifications.NewService(pool, sms, discardLogger()) // no WithPushSender

	_, bookingID := seedBooking(t, pool)

	if err := service.Notify(ctx, "booking.assigned", bookingID); err != nil {
		t.Fatalf("Notify: %v", err)
	}
	assertNotificationChannel(t, pool, bookingID, "booking.assigned", "SMS")
}

func assertNotificationChannel(t *testing.T, pool *pgxpool.Pool, bookingID uuid.UUID, eventType, wantChannel string) {
	t.Helper()
	var channel string
	if err := pool.QueryRow(context.Background(),
		"SELECT channel FROM notification_log WHERE booking_id=$1 AND event_type=$2", bookingID, eventType).
		Scan(&channel); err != nil {
		t.Fatal(err)
	}
	if channel != wantChannel {
		t.Errorf("channel = %q, want %q", channel, wantChannel)
	}
}

// ---------------------------------------------------------------------------

func discardLogger() *slog.Logger {
	return slog.New(slog.NewTextHandler(io.Discard, nil))
}

func seedBooking(t *testing.T, pool *pgxpool.Pool) (customerID, bookingID uuid.UUID) {
	t.Helper()
	ctx := context.Background()
	customerID = uuid.New()
	exec(t, pool, "INSERT INTO users (id, phone, name, role) VALUES ($1, $2, 'Ravi', 'CUSTOMER')", customerID, "+9190"+customerID.String()[:8])
	addressID := uuid.New()
	exec(t, pool, `INSERT INTO addresses (id, user_id, line1, city, pincode, geog)
		VALUES ($1, $2, '1 Rd', 'Bengaluru', '560001', ST_MakePoint(77.59,12.97)::geography)`, addressID, customerID)
	orderID := uuid.New()
	exec(t, pool, "INSERT INTO orders (id, customer_id) VALUES ($1, $2)", orderID, customerID)
	bookingID = uuid.New()
	exec(t, pool, "INSERT INTO bookings (id, order_id, customer_id, address_id) VALUES ($1, $2, $3, $4)", bookingID, orderID, customerID, addressID)
	_ = ctx
	return customerID, bookingID
}

func assertNotificationCount(t *testing.T, pool *pgxpool.Pool, bookingID uuid.UUID, eventType string, want int) {
	t.Helper()
	var count int
	if err := pool.QueryRow(context.Background(),
		"SELECT count(*) FROM notification_log WHERE booking_id=$1 AND event_type=$2", bookingID, eventType).
		Scan(&count); err != nil {
		t.Fatal(err)
	}
	if count != want {
		t.Errorf("notifications for %s = %d, want %d", eventType, count, want)
	}
}

func exec(t *testing.T, pool *pgxpool.Pool, sql string, args ...any) {
	t.Helper()
	if _, err := pool.Exec(context.Background(), sql, args...); err != nil {
		t.Fatalf("seed exec: %v\n  %s", err, sql)
	}
}
