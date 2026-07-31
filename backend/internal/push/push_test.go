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
