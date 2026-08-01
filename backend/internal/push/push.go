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

// fanOutResult is what one pass over a user's device tokens produced. Shared by NotifyUser (push is
// the only channel; a per-device send failure must be retried) and NotifyUserIfRegistered (push has
// an SMS fallback; a send failure should hand control back to the caller, not retry).
type fanOutResult struct {
	hasDevices bool
	delivered  bool
	sendErr    error
}

// fanOut sends notification to every device token registered for userID. It applies the same two
// rules regardless of caller: a token reporting Unregistered is DELETED (the device is gone;
// retrying it fails forever), and one device failing does not stop the others (a flaky tablet must
// not cost the phone its notification). It does NOT decide what "no delivery" means to the caller —
// NotifyUser and NotifyUserIfRegistered each interpret hasDevices/delivered/sendErr differently.
func (service *Service) fanOut(ctx context.Context, userID uuid.UUID, notification Notification) (fanOutResult, error) {
	queries := sqlcgen.New(service.pool)
	devices, err := queries.ListDeviceTokensForUser(ctx, userID)
	if err != nil {
		return fanOutResult{}, fmt.Errorf("reading device tokens: %w", err)
	}
	if len(devices) == 0 {
		return fanOutResult{}, nil
	}

	result := fanOutResult{hasDevices: true}
	for _, device := range devices {
		sendErr := service.sender.Send(ctx, device.Token, notification)
		switch {
		case sendErr == nil:
			result.delivered = true
		case errors.Is(sendErr, ErrTokenUnregistered):
			// Best effort: if the delete fails the next send will try again and delete again.
			if deleteErr := queries.DeleteDeviceToken(ctx, device.Token); deleteErr != nil {
				service.logDeleteFailure(deleteErr)
			}
		default:
			result.sendErr = sendErr
		}
	}
	return result, nil
}

// NotifyUser fans a notification out to every device the user has registered. Push is the ONLY
// routine channel for this caller (the technician assignment consumer), so a per-device failure
// must surface as an error the outbox can retry.
//
// Three rules, each learned from how push actually fails:
//  1. A token that reports Unregistered is DELETED, not retried. The device is gone; retrying it
//     fails on every outbox redelivery forever.
//  2. One device failing does not stop the others. A technician with a flaky tablet must still
//     get the notification on their phone.
//  3. No devices at all is SUCCESS. It means the technician has not granted permission — which
//     the app's permission gate exists to prevent — and wedging the consumer helps nobody.
func (service *Service) NotifyUser(ctx context.Context, userID uuid.UUID, notification Notification) error {
	result, err := service.fanOut(ctx, userID, notification)
	if err != nil {
		return err
	}
	if result.sendErr != nil {
		return fmt.Errorf("sending push: %w", result.sendErr)
	}
	return nil
}

// NotifyUserIfRegistered is for callers that have a non-push fallback channel (the customer
// notification path, which falls back to SMS). It reports whether at least one device accepted the
// notification; the caller is expected to fall back when it did not.
//
// delivered is false in BOTH of these cases, on purpose — the caller's response is identical
// either way, so this does not distinguish them:
//   - no device is registered for the user (never installed the app, or never granted permission)
//   - one or more devices are registered but EVERY send failed (FCM outage, every token stale)
//
// It never returns a "some devices failed" error the way NotifyUser does: unlike the technician,
// this caller has SMS to fall back to, so retrying the push half of the delivery buys nothing and
// risks a duplicate once the caller's fallback already reached the customer. A hard error is
// reserved for the one case the caller cannot recover from itself — failing to even read the
// device_tokens table.
func (service *Service) NotifyUserIfRegistered(ctx context.Context, userID uuid.UUID, notification Notification) (bool, error) {
	result, err := service.fanOut(ctx, userID, notification)
	if err != nil {
		return false, err
	}
	return result.delivered, nil
}

// logDeleteFailure records that a stale token could not be cleaned up. It NEVER logs the token
// itself — like the job link it replaced, a device token is a bearer credential.
func (service *Service) logDeleteFailure(err error) {
	if service.log == nil {
		return
	}
	service.log.Error("push: failed to delete unregistered device token", "err", err)
}
