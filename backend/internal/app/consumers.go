// Package app holds composition wiring that would otherwise bloat cmd/api/main.go. It may
// import any domain module (it is the layer that assembles them); the depguard "cores must not
// import consumers" rule deliberately does not constrain it.
package app

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"

	"github.com/google/uuid"

	"github.com/kokkondaBhanuteja/sethu-care/internal/alert"
	"github.com/kokkondaBhanuteja/sethu-care/internal/identity"
	"github.com/kokkondaBhanuteja/sethu-care/internal/ledger"
	"github.com/kokkondaBhanuteja/sethu-care/internal/money"
	"github.com/kokkondaBhanuteja/sethu-care/internal/notifications"
	"github.com/kokkondaBhanuteja/sethu-care/internal/ops"
	"github.com/kokkondaBhanuteja/sethu-care/internal/outbox"
	"github.com/kokkondaBhanuteja/sethu-care/internal/push"
	"github.com/kokkondaBhanuteja/sethu-care/internal/topics"
	"github.com/kokkondaBhanuteja/sethu-care/internal/verification"
)

// ConsumerDeps is everything the outbox consumers need. Collecting it here keeps main.go's
// composition root small as the number of event consumers grows.
type ConsumerDeps struct {
	Notifications *notifications.Service
	Ops           *ops.Service
	Verification  *verification.Service
	Ledger        *ledger.Service
	Identity      *identity.Service
	Alert         *alert.Service
	FailedCredit  money.Money
	DevEchoOTP    bool
	Logger        *slog.Logger

	// Push delivers the technician's assignment notification — the ONLY routine channel by which
	// they learn a job exists. Optional: without it, assignment notifies nobody, which is what
	// tests and the spec generator want.
	Push *push.Service
}

// NOTE ON `internal/joblink`: this struct used to also carry `JobLinks *joblink.Service` and
// `JobLinkBaseURL string` for an ops break-glass link this consumer set never actually issued —
// `joblink.Service.IssueIfAbsent`'s one caller was the assignment consumer Push replaced above, and
// nothing else in this codebase ever called it. Both fields were removed rather than wired to a
// real caller: the honest fallback for a technician with a dead handset is ops REASSIGNING the job
// (dispatch already supports this), not minting a link to work from a colleague's phone. Links
// already sent before this change keep resolving — `internal/joblink`, the `/jobs/link` endpoint,
// its auth middleware path, and the `/j/:token` route are all retained unchanged; see that
// package's own doc comment and `docs/superpowers/specs/2026-07-31-provider-app-slice-2-design.md`
// §1.

// RegisterConsumers wires every outbox consumer onto the dispatcher. This is THE list of
// event reactions — auto-search, dual-OTP issuance, billing, credits, notifications, ratings —
// so adding one means adding it here, once, and main.go stays a thin composition root.
func RegisterConsumers(dispatcher *outbox.Dispatcher, deps ConsumerDeps) {
	// Log every event first, for an at-a-glance trace of the stream.
	dispatcher.SubscribeAll(outbox.LoggingHandler(deps.Logger))

	// NOTIFICATIONS: the customer-facing voice. It sees every booking event and sends a message
	// for the ones a customer should hear about; the rest it skips.
	dispatcher.SubscribeAll(func(ctx context.Context, event outbox.Event) error {
		if event.AggregateType != "booking" {
			return nil
		}
		return deps.Notifications.Notify(ctx, event.EventType, event.AggregateID)
	})

	// AUTO-SEARCH: a confirmed booking moves itself into SEARCHING (and thus the assignment
	// queue) without an admin poking it.
	dispatcher.Subscribe(topics.BookingConfirmed.String(), func(ctx context.Context, event outbox.Event) error {
		return deps.Ops.StartSearch(ctx, event.AggregateID)
	})

	// THE ALERT ENGINE: an escalated booking becomes one CRITICAL alert in the admin console.
	// Idempotent like every consumer here — the alert row is keyed to the outbox event id, so
	// a redelivery inserts nothing.
	dispatcher.Subscribe(topics.BookingEscalated.String(), func(ctx context.Context, event outbox.Event) error {
		return deps.Alert.RecordBookingEscalation(ctx, event.ID, event.AggregateID)
	})

	// THE ASSIGNMENT NOTIFICATION: the technician learns about an auto-assigned job by PUSH — the
	// only routine channel. The SMS this replaced put the per-job message on the DLT critical path
	// and gave the technician a second credential to hold; push does neither.
	//
	// A technician with no registered device receives nothing, silently. That is what the app's
	// hard notification-permission gate exists to prevent, and it cannot be repaired from here.
	dispatcher.Subscribe(topics.BookingAssigned.String(), func(ctx context.Context, event outbox.Event) error {
		if deps.Push == nil {
			return nil // push not configured (tests, spec generation)
		}
		technicianID, err := deps.Ops.TechnicianForBooking(ctx, event.AggregateID)
		if errors.Is(err, ops.ErrNoTechnician) {
			// The booking moved on before we got here. Retrying will not help.
			return nil
		}
		if err != nil {
			return err
		}
		// Idempotent by construction: a redelivery sends the same notification to the same device,
		// and FCM collapses it under the same collapse key. A duplicate banner is a far smaller
		// harm than a missed job, so this deliberately does NOT gate on a first-delivery record.
		return deps.Push.NotifyUser(ctx, technicianID, push.Notification{
			Title:     "New job assigned",
			Body:      "Open the app to see the details.",
			BookingID: event.AggregateID,
		})
	})

	// DUAL OTP issuance: START code when the technician arrives, COMPLETION code when they say the
	// work is done. Verification happens interactively on the transition endpoint.
	dispatcher.Subscribe(topics.TechnicianArrived.String(), issueOTP(deps, verification.PurposeStart))
	dispatcher.Subscribe(topics.BookingAwaitingCompletion.String(), issueOTP(deps, verification.PurposeCompletion))

	// BILLING: a completed booking records its ledger entry (REVENUE or CASH_CUSTODY). The
	// payment method rides the event payload from the completion request.
	dispatcher.Subscribe(topics.BookingCompleted.String(), func(ctx context.Context, event outbox.Event) error {
		var payload struct {
			PaymentMethod string `json:"payment_method"`
		}
		if err := json.Unmarshal(event.Payload, &payload); err != nil {
			return fmt.Errorf("decoding booking.completed: %w", err)
		}
		return deps.Ledger.RecordCompletion(ctx, event.AggregateID, ledger.PaymentMethod(payload.PaymentMethod))
	})

	// CREDITS: a booking that FAILED (nobody could be found) gets a goodwill credit.
	dispatcher.Subscribe(topics.BookingFailed.String(), func(ctx context.Context, event outbox.Event) error {
		return deps.Ledger.IssueFailureCredit(ctx, event.AggregateID, deps.FailedCredit)
	})

	// RATINGS: a submitted review updates the technician's rating — the signal the assignment
	// queue ranks by. Reviews publishes; Identity (which owns technicians) recomputes.
	dispatcher.Subscribe(topics.ReviewSubmitted.String(), func(ctx context.Context, event outbox.Event) error {
		var payload struct {
			TechnicianID uuid.UUID `json:"technician_id"`
		}
		if err := json.Unmarshal(event.Payload, &payload); err != nil {
			return fmt.Errorf("decoding review.submitted: %w", err)
		}
		return deps.Identity.RecomputeTechnicianRating(ctx, payload.TechnicianID)
	})
}

// issueOTP returns an outbox handler that issues the START or COMPLETION code for the booking the
// event names and texts it to the customer. Idempotent: a redelivered event finds the code
// already issued (issued=false) and neither re-issues nor re-sends. In dev it also echoes the
// code to the log for local testing without a real handset.
func issueOTP(deps ConsumerDeps, purpose verification.Purpose) outbox.Handler {
	return func(ctx context.Context, event outbox.Event) error {
		code, issued, err := deps.Verification.IssueOTP(ctx, event.AggregateID, purpose)
		if err != nil {
			return err
		}
		if !issued {
			return nil // a live code already exists — nothing to send
		}
		if deps.DevEchoOTP {
			deps.Logger.Info("DEV job otp issued", "booking_id", event.AggregateID, "purpose", purpose, "code", code)
		}
		return deps.Notifications.SendJobCode(ctx, event.AggregateID, purpose.String(), code)
	}
}
