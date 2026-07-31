// Package push owns device tokens and the sending of notifications to them.
//
// It is a CORE: it must not import any consumer. The FCM transport is behind the Sender interface
// so the whole package works, and is testable, with no credentials configured — which matters
// because credentials arrive last.
package push

import (
	"context"
	"fmt"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/kokkondaBhanuteja/sethu-care/internal/storage/sqlcgen"
)

// Notification is one message to one device. Deliberately small: title, body, and the booking the
// tap should open.
type Notification struct {
	Title     string
	Body      string
	BookingID uuid.UUID
}

// Sender delivers to one device token. ErrTokenUnregistered tells the caller to forget the token.
type Sender interface {
	Send(ctx context.Context, token string, notification Notification) error
}

// ErrTokenUnregistered means the device is gone — uninstalled, wiped, token rotated. It is not a
// failure to retry; the row should be deleted.
var ErrTokenUnregistered = fmt.Errorf("push: device token is no longer registered")

type Service struct {
	pool   *pgxpool.Pool
	sender Sender
}

func NewService(pool *pgxpool.Pool, sender Sender) *Service {
	return &Service{pool: pool, sender: sender}
}

// Register upserts a device token, keyed on the token itself rather than on (userID, platform):
// the token IS the device, and the same handset can change hands between technicians, so the last
// registration is the truthful one.
func (service *Service) Register(ctx context.Context, userID uuid.UUID, platform, token string) error {
	validPlatform, err := ParsePlatform(platform)
	if err != nil {
		return err
	}
	queries := sqlcgen.New(service.pool)
	if err := queries.RegisterDeviceToken(ctx, sqlcgen.RegisterDeviceTokenParams{
		UserID:   userID,
		Platform: validPlatform.String(),
		Token:    token,
	}); err != nil {
		return fmt.Errorf("registering device: %w", err)
	}
	return nil
}

// Unregister deletes a device token by token alone — deliberate, since the token is the only thing
// the caller can know about their own device, and a caller can only ever delete their own token
// (there is nothing else reachable through it).
func (service *Service) Unregister(ctx context.Context, token string) error {
	queries := sqlcgen.New(service.pool)
	if err := queries.DeleteDeviceToken(ctx, token); err != nil {
		return fmt.Errorf("unregistering device: %w", err)
	}
	return nil
}
