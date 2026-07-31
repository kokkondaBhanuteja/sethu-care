package push

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"time"
)

// FCMSender delivers through Firebase Cloud Messaging HTTP v1.
//
// FCM covers BOTH platforms — the Apple Push key is uploaded to Firebase rather than used directly
// — so this is one transport, not two.
type FCMSender struct {
	projectID  string
	httpClient *http.Client
	// accessToken returns a live OAuth2 bearer for the service account. Injected rather than built
	// here so the token source can be swapped and tested without credentials.
	accessToken func(ctx context.Context) (string, error)
}

func NewFCMSender(projectID string, accessToken func(ctx context.Context) (string, error)) *FCMSender {
	return &FCMSender{
		projectID:   projectID,
		accessToken: accessToken,
		httpClient:  &http.Client{Timeout: 10 * time.Second},
	}
}

func (sender *FCMSender) Send(ctx context.Context, token string, notification Notification) (err error) {
	// collapseKey is the booking id: an outbox redelivery sends the SAME notification for the SAME
	// job, and FCM/APNs replace a still-pending notification under a collapse key instead of
	// stacking a second banner. This is what lets the booking.assigned consumer skip a
	// first-delivery record and stay idempotent by construction rather than by a guard row.
	collapseKey := notification.BookingID.String()
	payload := map[string]any{
		"message": map[string]any{
			"token": token,
			"notification": map[string]any{
				"title": notification.Title,
				"body":  notification.Body,
			},
			// The data block is what the app reads on tap to open the right job.
			"data":    map[string]string{"booking_id": notification.BookingID.String()},
			"android": map[string]any{"priority": "high", "collapse_key": collapseKey},
			"apns": map[string]any{
				"headers": map[string]string{
					"apns-priority":    "10",
					"apns-collapse-id": collapseKey,
				},
				"payload": map[string]any{"aps": map[string]any{"sound": "default"}},
			},
		},
	}
	body, err := json.Marshal(payload)
	if err != nil {
		return fmt.Errorf("encoding push payload: %w", err)
	}

	bearer, err := sender.accessToken(ctx)
	if err != nil {
		return fmt.Errorf("obtaining FCM credentials: %w", err)
	}

	url := fmt.Sprintf("https://fcm.googleapis.com/v1/projects/%s/messages:send", sender.projectID)
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, url, bytes.NewReader(body))
	if err != nil {
		return fmt.Errorf("building push request: %w", err)
	}
	request.Header.Set("Authorization", "Bearer "+bearer)
	request.Header.Set("Content-Type", "application/json")

	response, err := sender.httpClient.Do(request)
	if err != nil {
		return fmt.Errorf("sending push: %w", err)
	}
	// Close the body and surface a close error only if the call otherwise succeeded (a named
	// return so both bodyclose and errcheck are satisfied without discarding the error).
	defer func() {
		if closeErr := response.Body.Close(); closeErr != nil && err == nil {
			err = fmt.Errorf("closing push response: %w", closeErr)
		}
	}()

	switch response.StatusCode {
	case http.StatusOK:
		return nil
	// 404 UNREGISTERED and 403 SenderIdMismatch both mean this token will never work again.
	case http.StatusNotFound, http.StatusForbidden:
		return ErrTokenUnregistered
	default:
		// The token is NOT included: it is a bearer credential for a device.
		return fmt.Errorf("push: FCM returned %d", response.StatusCode)
	}
}
