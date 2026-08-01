package push_test

import (
	"context"
	"errors"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/kokkondaBhanuteja/sethu-care/internal/push"
	"github.com/kokkondaBhanuteja/sethu-care/internal/storage/storagetest"
)

const migrationsDir = "../../db/migrations"

type recordingSender struct {
	sent     []string
	failWith map[string]error
}

func (sender *recordingSender) Send(_ context.Context, token string, _ push.Notification) error {
	if err, found := sender.failWith[token]; found {
		return err
	}
	sender.sent = append(sender.sent, token)
	return nil
}

// A device that has been wiped or reinstalled reports Unregistered forever. Retrying it would
// fail the consumer on every redelivery, so the row is deleted instead.
func TestNotifyUserDeletesUnregisteredTokens(t *testing.T) {
	pool := newTestPool(t)
	userID := insertUser(t, pool)
	insertToken(t, pool, userID, "dead-token")
	insertToken(t, pool, userID, "live-token")

	sender := &recordingSender{failWith: map[string]error{"dead-token": push.ErrTokenUnregistered}}
	service := push.NewService(pool, sender, nil)

	if err := service.NotifyUser(t.Context(), userID, push.Notification{Title: "New job"}); err != nil {
		t.Fatalf("NotifyUser: %v", err)
	}

	if len(sender.sent) != 1 || sender.sent[0] != "live-token" {
		t.Errorf("sent = %v, want [live-token]", sender.sent)
	}
	var remaining int
	if err := pool.QueryRow(t.Context(),
		`SELECT count(*) FROM device_tokens WHERE token = 'dead-token'`).Scan(&remaining); err != nil {
		t.Fatalf("counting: %v", err)
	}
	if remaining != 0 {
		t.Error("an unregistered token was not deleted")
	}
}

// One device failing transiently must not silence the technician's other devices.
func TestNotifyUserContinuesAfterOneFailure(t *testing.T) {
	pool := newTestPool(t)
	userID := insertUser(t, pool)
	insertToken(t, pool, userID, "flaky-token")
	insertToken(t, pool, userID, "good-token")

	sender := &recordingSender{failWith: map[string]error{"flaky-token": errors.New("network")}}
	service := push.NewService(pool, sender, nil)

	err := service.NotifyUser(t.Context(), userID, push.Notification{Title: "New job"})
	if err == nil {
		t.Error("NotifyUser returned nil; a transient failure must surface so the outbox retries")
	}
	if len(sender.sent) != 1 || sender.sent[0] != "good-token" {
		t.Errorf("sent = %v, want [good-token] - the loop must continue past a failure", sender.sent)
	}
}

// A technician with no registered device is not an error. They cannot receive work, which is what
// the app's permission gate exists to prevent, but the consumer must not wedge.
func TestNotifyUserWithNoDevicesSucceeds(t *testing.T) {
	pool := newTestPool(t)
	userID := insertUser(t, pool)
	service := push.NewService(pool, &recordingSender{}, nil)

	if err := service.NotifyUser(t.Context(), userID, push.Notification{Title: "New job"}); err != nil {
		t.Errorf("NotifyUser with no devices = %v, want nil", err)
	}
}

// A customer with no registered device cannot receive push at all. Unlike the technician's
// NotifyUser, this must NOT be conflated with an error — the caller (notifications.Notify) uses
// the false to decide "send SMS instead", so a wrong answer here would either silence the customer
// (if this returned true) or send them a redundant SMS (if it returned an error the caller treated
// as failure).
func TestNotifyUserIfRegisteredWithNoDevicesReportsNotDelivered(t *testing.T) {
	pool := newTestPool(t)
	userID := insertUser(t, pool)
	service := push.NewService(pool, &recordingSender{}, nil)

	delivered, err := service.NotifyUserIfRegistered(t.Context(), userID, push.Notification{Title: "Assigned"})
	if err != nil {
		t.Fatalf("NotifyUserIfRegistered: %v", err)
	}
	if delivered {
		t.Error("delivered = true with zero registered devices, want false")
	}
}

// One live device is enough to call it delivered — the caller must not also fall back to SMS.
func TestNotifyUserIfRegisteredDeliversToLiveDevice(t *testing.T) {
	pool := newTestPool(t)
	userID := insertUser(t, pool)
	insertToken(t, pool, userID, "live-token")
	sender := &recordingSender{}
	service := push.NewService(pool, sender, nil)

	delivered, err := service.NotifyUserIfRegistered(t.Context(), userID, push.Notification{Title: "Assigned"})
	if err != nil {
		t.Fatalf("NotifyUserIfRegistered: %v", err)
	}
	if !delivered {
		t.Error("delivered = false with a live device, want true")
	}
	if len(sender.sent) != 1 || sender.sent[0] != "live-token" {
		t.Errorf("sent = %v, want [live-token]", sender.sent)
	}
}

// This is the case a customer would otherwise fall silent on: they DID register a device, but it
// is stale (uninstalled without unregistering) or the push transport is momentarily down. Unlike
// NotifyUser, this must NOT surface as an error — the caller's contract is "false means fall back
// to SMS", and an error here would either wedge the outbox consumer or (if mishandled) leave the
// customer with neither channel.
func TestNotifyUserIfRegisteredReportsNotDeliveredWhenEveryDeviceFails(t *testing.T) {
	pool := newTestPool(t)
	userID := insertUser(t, pool)
	insertToken(t, pool, userID, "dead-token")
	insertToken(t, pool, userID, "flaky-token")
	sender := &recordingSender{failWith: map[string]error{
		"dead-token":  push.ErrTokenUnregistered,
		"flaky-token": errors.New("fcm unavailable"),
	}}
	service := push.NewService(pool, sender, nil)

	delivered, err := service.NotifyUserIfRegistered(t.Context(), userID, push.Notification{Title: "Assigned"})
	if err != nil {
		t.Fatalf("NotifyUserIfRegistered returned an error (want nil so the caller falls back to SMS): %v", err)
	}
	if delivered {
		t.Error("delivered = true, want false — every device failed")
	}
}

// A device that failed with a mix of successes still counts as delivered — the customer got the
// banner on at least one live device, so Notify must not also text them.
func TestNotifyUserIfRegisteredDeliversWhenOneOfSeveralDevicesSucceeds(t *testing.T) {
	pool := newTestPool(t)
	userID := insertUser(t, pool)
	insertToken(t, pool, userID, "dead-token")
	insertToken(t, pool, userID, "live-token")
	sender := &recordingSender{failWith: map[string]error{"dead-token": push.ErrTokenUnregistered}}
	service := push.NewService(pool, sender, nil)

	delivered, err := service.NotifyUserIfRegistered(t.Context(), userID, push.Notification{Title: "Assigned"})
	if err != nil {
		t.Fatalf("NotifyUserIfRegistered: %v", err)
	}
	if !delivered {
		t.Error("delivered = false, want true — one device out of two succeeded")
	}
}

// TRIPWIRE, not a feature test: NoopSender.Send returns nil (success) on every call — correct for
// NotifyUser (an unconfigured transport must not wedge the technician's outbox consumer), but a
// HAZARD for any caller of NotifyUserIfRegistered that treats delivered=true as "the customer got
// it": here nothing was actually sent anywhere. This is exactly why cmd/api/main.go only wires
// notifications.WithPushSender when SETHU_FCM_PROJECT_ID is configured, instead of unconditionally
// wrapping pushService (which may be backed by NoopSender). If NoopSender ever grows real
// "unconfigured" signaling, this test should start failing and the main.go comment should be
// revisited alongside it.
func TestNotifyUserIfRegisteredAgainstNoopSenderReportsDeliveredWithNothingActuallySent(t *testing.T) {
	pool := newTestPool(t)
	userID := insertUser(t, pool)
	insertToken(t, pool, userID, "registered-but-unreachable-token")
	service := push.NewService(pool, push.NoopSender{}, nil)

	delivered, err := service.NotifyUserIfRegistered(t.Context(), userID, push.Notification{Title: "Assigned"})
	if err != nil {
		t.Fatalf("NotifyUserIfRegistered: %v", err)
	}
	if !delivered {
		t.Fatal("delivered = false against NoopSender — this test's premise (nil looks like success) no longer holds; re-check the main.go FCM-configured guard is still needed")
	}
}

// ---------------------------------------------------------------------------

func newTestPool(t *testing.T) *pgxpool.Pool {
	t.Helper()
	return storagetest.NewPool(t, migrationsDir)
}

// insertUser seeds a bare technician user — NotifyUser only ever needs a user id to look devices
// up against, so the row carries nothing beyond what the users table requires.
func insertUser(t *testing.T, pool *pgxpool.Pool) uuid.UUID {
	t.Helper()
	userID := uuid.New()
	exec(t, pool, "INSERT INTO users (id, phone, name, role) VALUES ($1, $2, 'Asha', 'TECHNICIAN')",
		userID, "+9190"+userID.String()[:8])
	return userID
}

func insertToken(t *testing.T, pool *pgxpool.Pool, userID uuid.UUID, token string) {
	t.Helper()
	exec(t, pool, "INSERT INTO device_tokens (user_id, platform, token) VALUES ($1, 'android', $2)",
		userID, token)
}

func exec(t *testing.T, pool *pgxpool.Pool, sql string, args ...any) {
	t.Helper()
	if _, err := pool.Exec(context.Background(), sql, args...); err != nil {
		t.Fatalf("seed exec: %v\n  %s", err, sql)
	}
}
