// Package notifications is the customer-facing voice of the system. It consumes domain
// events off the outbox and, for the ones a customer should hear about, records and sends a
// message. Every send is logged to notification_log (append-only) so there is a durable
// record of what the customer was told.
package notifications

import (
	"context"
	"fmt"
	"log/slog"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/kokkondaBhanuteja/sethu-care/internal/sms"
	"github.com/kokkondaBhanuteja/sethu-care/internal/storage/sqlcgen"
	"github.com/kokkondaBhanuteja/sethu-care/internal/topics"
)

// Channel is how a message reaches the customer. Stored as TEXT + CHECK on notification_log.channel;
// the Go constants are the source of truth, pinned to the DB CHECK by internal/schema.
type Channel string

const (
	ChannelSMS  Channel = "SMS"
	ChannelPush Channel = "PUSH"
)

// AllChannels lists every channel, in declaration order. The drift test asserts this set equals the
// notification_log.channel CHECK constraint.
func AllChannels() []Channel {
	return []Channel{ChannelSMS, ChannelPush}
}

func (channel Channel) Valid() bool {
	switch channel {
	case ChannelSMS, ChannelPush:
		return true
	}
	return false
}

func (channel Channel) String() string { return string(channel) }

// ParseChannel validates a raw string at a trust boundary.
func ParseChannel(raw string) (Channel, error) {
	channel := Channel(raw)
	if !channel.Valid() {
		return "", fmt.Errorf("notifications: unknown channel %q", raw)
	}
	return channel, nil
}

// Service records customer notifications and hands them to a Sender for delivery. It owns the
// durable record (notification_log); the Sender owns the wire.
type Service struct {
	pool   *pgxpool.Pool
	sender Sender
	otp    sms.Sender // optional: dedicated OTP transport (e.g. MSG91's DLT template)
	push   PushSender // optional: push-first channel for push-worthy events (see WithPushSender)
	log    *slog.Logger
}

// Option configures the Service at construction.
type Option func(*Service)

// WithOTPSender routes job start/completion codes through a dedicated OTP transport (MSG91's
// approved template) instead of the generic notification Sender. Without it, job codes fall back
// to the generic Sender (dev/logging).
func WithOTPSender(sender sms.Sender) Option {
	return func(service *Service) { service.otp = sender }
}

// WithPushSender lets Notify prefer a push notification over SMS for the small set of events worth
// a lock-screen banner (see pushWorthyEvents), when the customer has at least one registered
// device. Without it (nil push field, the zero value), every event is SMS-only — today's behavior,
// and always the behavior for a customer who never installed the app or never granted permission.
//
// PushSender is declared here rather than importing internal/push's *push.Service directly: this
// package's own CLAUDE.md forbids depending on another domain service — it is a leaf outbox
// consumer, not a caller of one. internal/app (which is allowed to see every domain module) supplies
// the concrete adapter around *push.Service.
func WithPushSender(sender PushSender) Option {
	return func(service *Service) { service.push = sender }
}

// PushNotification is one push-worthy customer event. Deliberately a local, minimal type (not
// internal/push.Notification) — see WithPushSender's doc comment on why this package does not
// import internal/push.
type PushNotification struct {
	Title     string
	Body      string
	BookingID uuid.UUID
}

// PushSender is the push half of Notify's channel-selection rule.
type PushSender interface {
	// NotifyUserIfRegistered delivers to every device the user has registered and reports whether
	// at least one accepted it. false covers BOTH "no device registered" and "every device
	// failed" — Notify treats them identically: fall back to SMS, so the customer is never left
	// silent just because their push channel is stale or momentarily down.
	NotifyUserIfRegistered(ctx context.Context, userID uuid.UUID, notification PushNotification) (bool, error)
}

func NewService(pool *pgxpool.Pool, sender Sender, log *slog.Logger, opts ...Option) *Service {
	service := &Service{pool: pool, sender: sender, log: log}
	for _, opt := range opts {
		opt(service)
	}
	return service
}

// Notify sends the customer the message for a booking event, if that event has one. It is an
// outbox consumer, so it is IDEMPOTENT: the (booking_id, event_type) unique index means a
// redelivered event records and sends nothing.
//
// Events without a customer-facing message (booking.created, booking.confirmed's internal
// SEARCH, etc.) are skipped — Notify returns nil so the outbox marks them handled.
func (service *Service) Notify(ctx context.Context, eventType string, bookingID uuid.UUID) error {
	body, ok := messageFor(eventType)
	if !ok {
		return nil // nothing to say for this event
	}

	recipient, err := sqlcgen.New(service.pool).GetNotificationRecipient(ctx, bookingID)
	if err != nil {
		return fmt.Errorf("finding notification recipient: %w", err)
	}

	// CHANNEL SELECTION — one notification per event, never both: a customer with a live push
	// device gets the free, immediate lock-screen banner; everyone else (no app, no permission, or
	// a push that reached zero devices) gets the SMS that has always been the floor. Re-evaluated
	// on every call rather than cached, because a customer's device set changes across a booking's
	// lifetime (sign-out unregisters it, a fresh install re-registers it) — "SMS last time" must
	// not pin "SMS forever", and vice versa.
	channel := ChannelSMS
	pushDelivered := false
	if service.push != nil && isPushWorthy(eventType) {
		delivered, pushErr := service.push.NotifyUserIfRegistered(ctx, recipient.ID, PushNotification{
			Title:     pushTitleFor(eventType),
			Body:      body,
			BookingID: bookingID,
		})
		if pushErr != nil {
			// A real infrastructure failure (e.g. the device_tokens read itself failed), not "no
			// device"/"send failed" — those are folded into delivered=false by design (see
			// PushSender's doc comment) and are handled by falling through to SMS below, not here.
			return fmt.Errorf("checking push delivery: %w", pushErr)
		}
		if delivered {
			channel = ChannelPush
			pushDelivered = true
		}
	}

	bookingRef := bookingID
	inserted, err := sqlcgen.New(service.pool).InsertNotification(ctx, sqlcgen.InsertNotificationParams{
		RecipientID: recipient.ID,
		Channel:     string(channel),
		EventType:   eventType,
		BookingID:   &bookingRef,
		Body:        body,
	})
	if err != nil {
		return fmt.Errorf("recording notification: %w", err)
	}
	if inserted == 0 {
		return nil // already sent (redelivery)
	}
	if pushDelivered {
		return nil // delivered above — sending SMS too would double-notify the same event
	}

	// The row is committed; now hand it to the delivery port. A Send failure returns an error
	// so the outbox retries — at-least-once, matching every other consumer.
	return service.sender.Send(ctx, Outbound{
		Channel:   ChannelSMS,
		Recipient: recipient.Phone,
		EventType: eventType,
		Body:      body,
	})
}

// SendJobCode delivers a freshly issued job OTP (the START or COMPLETION code) to the booking's
// customer, who then reads it aloud to the technician. It goes straight through the delivery
// port and is deliberately NOT written to notification_log: persisting a plaintext OTP would
// turn the audit log into a credential store. Idempotency is upstream — the caller only issues
// (and so only sends) a code once per live challenge.
func (service *Service) SendJobCode(ctx context.Context, bookingID uuid.UUID, purpose, code string) error {
	recipient, err := sqlcgen.New(service.pool).GetNotificationRecipient(ctx, bookingID)
	if err != nil {
		return fmt.Errorf("finding otp recipient: %w", err)
	}
	// A dedicated OTP transport (MSG91) owns the message text via its approved template, so it takes
	// only the code. Without one, fall back to the generic Sender with our own copy (dev/logging).
	if service.otp != nil {
		return service.otp.SendOTP(ctx, recipient.Phone, code)
	}
	return service.sender.Send(ctx, Outbound{
		Channel:   ChannelSMS,
		Recipient: recipient.Phone,
		EventType: "otp." + purpose,
		Body:      codeMessage(purpose, code),
	})
}

// codeMessage is the SMS copy for a job OTP. START begins the work; COMPLETION closes it out.
func codeMessage(purpose, code string) string {
	switch purpose {
	case "COMPLETION":
		return fmt.Sprintf("Your SETHU-CARE completion code is %s. Share it with your technician once the work is done.", code)
	default:
		return fmt.Sprintf("Your SETHU-CARE start code is %s. Share it with your technician to begin.", code)
	}
}

// messageFor is the template for each customer-facing event. Events not listed here produce
// no notification. Kept deliberately simple (no per-booking interpolation yet) — the point is
// the pipeline, not the copy.
// customerMessages maps a booking event to the message the customer hears. Events NOT listed here
// (booking.created, booking.confirmed, booking.awaiting_completion, review.submitted) have no
// customer-facing message and are skipped. Keyed by topics.EventName, so a renamed or mistyped topic
// is a compile error rather than a silently unsent message.
var customerMessages = map[topics.EventName]string{
	topics.BookingAssigned:   "A technician has been assigned to your booking.",
	topics.TechnicianEnRoute: "Your technician is on the way.",
	topics.TechnicianArrived: "Your technician has arrived. We've texted you a start code to share with them.",
	topics.BookingStarted:    "Your service has started.",
	topics.BookingCompleted:  "Your service is complete. Thank you for choosing SETHU-CARE!",
	topics.BookingEscalated:  "We're personally arranging a technician for you — we'll confirm shortly.",
	// Deliberately promises no credit. IssueFailureCredit returns early when the configured
	// amount is zero (ledger/service.go:113), so the old copy could be flatly untrue; and even
	// at the ₹100 default the customer has nowhere to see or spend the credit yet, which turns
	// a goodwill gesture into a support call asking where it went. FAILED is reachable only from
	// SEARCHING and ESCALATED (statemachine.go:110-111) — both before any work or payment — so
	// "not charged" is safe to state, and it is the thing the customer actually wants to know.
	// Restore the credit line when the customer app can display a balance.
	topics.BookingFailed:      "We're sorry — we couldn't find a technician for your booking. You have not been charged. Please try booking again.",
	topics.BookingCancelled:   "Your booking has been cancelled.",
	topics.BookingRescheduled: "Your booking has been rescheduled.",
}

func messageFor(eventType string) (string, bool) {
	body, ok := customerMessages[topics.EventName(eventType)]
	return body, ok
}

// pushWorthyEvents is the subset of customerMessages that also earns a lock-screen push when the
// customer has a registered device. Deliberately small — an over-notifying app gets its
// notifications turned off, which loses the channel for every future event, including the ones
// that matter:
//
//   - BookingAssigned: the customer has been waiting on an empty search screen; a technician now
//     exists for their job. Genuinely new, and worth interrupting them for.
//   - TechnicianEnRoute: "get ready, they're close" — actionable in the next few minutes, unlike a
//     status the customer can only watch happen on the live screen.
//
// Deliberately NOT pushed:
//   - TechnicianArrived: fires in the same moment as the job START code SMS (SendJobCode, sent by a
//     separate consumer in internal/app). The customer is about to get a lock-screen SMS with the
//     one thing they actually need (the code); a push here is a second interruption for the same
//     moment, not new information.
//   - BookingStarted / BookingCompleted: the customer is standing WITH the technician when these
//     fire. They already know.
//   - BookingEscalated / BookingFailed / BookingCancelled / BookingRescheduled: rare edge paths
//     where the customer is typically already looking at the app or on the phone with support; SMS
//     is durable enough and does not need lock-screen urgency.
var pushWorthyEvents = map[topics.EventName]bool{
	topics.BookingAssigned:   true,
	topics.TechnicianEnRoute: true,
}

func isPushWorthy(eventType string) bool {
	return pushWorthyEvents[topics.EventName(eventType)]
}

// pushTitleFor is the lock-screen title for a push-worthy event. Kept separate from the SMS body
// (messageFor): a push title is the bolded chrome above the body, so it names the update rather
// than repeating the full sentence a second time.
func pushTitleFor(eventType string) string {
	if topics.EventName(eventType) == topics.TechnicianEnRoute {
		return "Technician on the way"
	}
	return "Technician assigned"
}

// jobLinkEventType is the notification kind for the technician's job link.
//
// IT MUST NOT BE topics.BookingAssigned. notification_log is unique on (booking_id, event_type),
// and the customer's "a technician has been assigned" message already occupies that pair. Reusing
// it would make InsertNotification return zero rows, Notify's redelivery guard would read that as
// "already sent", and the technician would silently never be texted — an automatically assigned
// job nobody is told about, which is worse than a manually assigned one.
const jobLinkEventType = "technician.job_link"

// SendJobLink texts the assigned technician the link to their job.
//
// THE URL IS A CREDENTIAL, so it is never written to notification_log — the same rule SendJobCode
// follows for OTPs, and for the same reason: an audit log full of live bearer tokens is a worse
// problem than the one it solves. The logged body records that a link was sent, not which one.
//
// In development the generic Sender is a LogSender, so the URL does reach a log file. That is the
// same accepted exposure as SETHU_DEV_OTP, and in production MSG91's approved template owns the
// message.
func (service *Service) SendJobLink(ctx context.Context, bookingID, technicianID uuid.UUID, url string) error {
	queries := sqlcgen.New(service.pool)

	technician, err := queries.GetUserContact(ctx, technicianID)
	if err != nil {
		return fmt.Errorf("finding technician contact: %w", err)
	}

	bookingRef := bookingID
	inserted, err := queries.InsertNotification(ctx, sqlcgen.InsertNotificationParams{
		RecipientID: technician.ID,
		Channel:     string(ChannelSMS),
		EventType:   jobLinkEventType,
		BookingID:   &bookingRef,
		// Token-free on purpose — see above.
		Body: "New SETHU-CARE job assigned. Open your job link to start.",
	})
	if err != nil {
		return fmt.Errorf("recording job link notification: %w", err)
	}
	if inserted == 0 {
		return nil // already sent (redelivery)
	}

	return service.sender.Send(ctx, Outbound{
		Channel:   ChannelSMS,
		Recipient: technician.Phone,
		EventType: jobLinkEventType,
		Body:      jobLinkMessage(url),
	})
}

// jobLinkMessage is the SMS the technician receives. Short, because the link is the payload and a
// long preamble pushes it onto a second segment.
func jobLinkMessage(url string) string {
	return fmt.Sprintf("New SETHU-CARE job. Open %s to start.", url)
}
