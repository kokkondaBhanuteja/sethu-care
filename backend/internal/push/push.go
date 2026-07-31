// Package push owns device tokens and the sending of notifications to them.
//
// It is a CORE: it must not import any consumer. The FCM transport is behind the Sender interface
// so the whole package works, and is testable, with no credentials configured — which matters
// because credentials arrive last.
package push

import (
	"context"
	"errors"
	"fmt"
	"log/slog"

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
	log    *slog.Logger
}

func NewService(pool *pgxpool.Pool, sender Sender, log *slog.Logger) *Service {
	return &Service{pool: pool, sender: sender, log: log}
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

// NotifyUser fans a notification out to every device the user has registered.
//
// Three rules, each learned from how push actually fails:
//  1. A token that reports Unregistered is DELETED, not retried. The device is gone; retrying it
//     fails on every outbox redelivery forever.
//  2. One device failing does not stop the others. A technician with a flaky tablet must still
//     get the notification on their phone.
//  3. No devices at all is SUCCESS. It means the technician has not granted permission — which
//     the app's permission gate exists to prevent — and wedging the consumer helps nobody.
func (service *Service) NotifyUser(ctx context.Context, userID uuid.UUID, notification Notification) error {
	queries := sqlcgen.New(service.pool)
	devices, err := queries.ListDeviceTokensForUser(ctx, userID)
	if err != nil {
		return fmt.Errorf("reading device tokens: %w", err)
	}

	var lastErr error
	for _, device := range devices {
		sendErr := service.sender.Send(ctx, device.Token, notification)
		switch {
		case sendErr == nil:
		case errors.Is(sendErr, ErrTokenUnregistered):
			// Best effort: if the delete fails the next send will try again and delete again.
			if deleteErr := queries.DeleteDeviceToken(ctx, device.Token); deleteErr != nil {
				service.logDeleteFailure(deleteErr)
			}
		default:
			lastErr = sendErr
		}
	}
	if lastErr != nil {
		return fmt.Errorf("sending push: %w", lastErr)
	}
	return nil
}

// logDeleteFailure records that a stale token could not be cleaned up. It NEVER logs the token
// itself — like the job link it replaced, a device token is a bearer credential.
func (service *Service) logDeleteFailure(err error) {
	if service.log == nil {
		return
	}
	service.log.Error("push: failed to delete unregistered device token", "err", err)
}
