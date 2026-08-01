package app

import (
	"context"

	"github.com/google/uuid"

	"github.com/kokkondaBhanuteja/sethu-care/internal/notifications"
	"github.com/kokkondaBhanuteja/sethu-care/internal/push"
)

// customerPushSender adapts *push.Service to notifications.PushSender, translating between the two
// packages' own local Notification types.
//
// This adapter lives HERE — neither in internal/push nor internal/notifications — because neither
// package is allowed to see the other: internal/notifications' own CLAUDE.md forbids depending on
// another domain service (it is a leaf outbox consumer), and internal/push does not know SMS or
// notification_log exist. internal/app is the one layer explicitly exempt from those restrictions
// (it is the assembly layer, not a core), so the translation happens here.
type customerPushSender struct {
	push *push.Service
}

// NewCustomerPushSender wires a *push.Service into the notifications.PushSender interface that
// notifications.Service.Notify consults for its channel-selection rule: push a booking event to a
// customer's registered device when it delivers, SMS otherwise — never both. See
// notifications.WithPushSender's doc comment for the full rule.
func NewCustomerPushSender(pushService *push.Service) notifications.PushSender {
	return customerPushSender{push: pushService}
}

func (sender customerPushSender) NotifyUserIfRegistered(ctx context.Context, userID uuid.UUID, notification notifications.PushNotification) (bool, error) {
	return sender.push.NotifyUserIfRegistered(ctx, userID, push.Notification{
		Title:     notification.Title,
		Body:      notification.Body,
		BookingID: notification.BookingID,
	})
}
