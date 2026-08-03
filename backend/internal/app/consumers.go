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
	"time"

	"github.com/google/uuid"

	"github.com/kokkondaBhanuteja/sethu-care/internal/address"
	"github.com/kokkondaBhanuteja/sethu-care/internal/alert"
	"github.com/kokkondaBhanuteja/sethu-care/internal/booking"
	"github.com/kokkondaBhanuteja/sethu-care/internal/catalog"
	"github.com/kokkondaBhanuteja/sethu-care/internal/identity"
	"github.com/kokkondaBhanuteja/sethu-care/internal/ledger"
	"github.com/kokkondaBhanuteja/sethu-care/internal/money"
	"github.com/kokkondaBhanuteja/sethu-care/internal/notifications"
	"github.com/kokkondaBhanuteja/sethu-care/internal/ops"
	"github.com/kokkondaBhanuteja/sethu-care/internal/order"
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

	// Slice C3 — the appliance store's fulfilment (docs/superpowers/specs/2026-08-01-appliance-
	// store-design.md): order.paid claims the paid order's units (Catalog), and appliance.sold
	// auto-creates the delivery-and-install booking (Booking), against the customer's saved
	// address (Address). All four required together — nil panics the first time either consumer
	// fires, deliberately: a partially-wired appliance store is worse than a loud crash at
	// startup-adjacent code, the same reasoning FailedCredit's non-optionality already follows.
	Catalog *catalog.Catalog
	Order   *order.Service
	Address *address.Service
	Booking *booking.Service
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

	// FULFILMENT (slice C3 — see internal/topics.OrderPaid's own doc): a product order's payment
	// captured. Claim its units, or — stock ran out between checkout and payment — refund.
	dispatcher.Subscribe(topics.OrderPaid.String(), handleOrderPaid(deps))

	// THE WARRANTY CHAIN CLOSES HERE (slice C3 — see internal/topics.ApplianceSold's own doc): a
	// unit was just claimed. Auto-create its delivery-and-install booking, MANUAL assignment,
	// against the customer's saved address.
	dispatcher.Subscribe(topics.ApplianceSold.String(), handleApplianceSold(deps))
}

// orderPaidPayload mirrors internal/ledger's own orderPaidEvent (unexported there — this is the
// wire contract, not a shared Go type, the same convention issueOTP's callers and RATINGS above
// already use for every other event payload).
type orderPaidPayload struct {
	OrderID    uuid.UUID `json:"order_id"`
	CustomerID uuid.UUID `json:"customer_id"`
}

// handleOrderPaid claims the paid order's units (internal/catalog.ClaimUnits, itself one
// transaction covering every line) or, when stock ran out between checkout and payment
// (catalog.ErrOutOfStock), records the out-of-stock refund. Idempotent: ClaimUnits' own
// AlreadyClaimed guard means a redelivered order.paid claims nothing a second time, and
// RecordOutOfStockRefund's CreditExistsForOrder guard means a redelivered event after a refund
// credits nothing a second time either.
//
// Deliberately does nothing for a SERVICE order's payment: internal/ledger.CaptureUPIPayment
// only ever emits order.paid when the captured payment carries no booking (see that function's
// own doc) — a service order's payment always has one — so in practice this branch never fires
// for a booking payment. The Kind check below is the second, defence-in-depth line: if that
// ever changes, this consumer still does the right (a no-op) thing instead of trying to claim
// units for an order that has none.
func handleOrderPaid(deps ConsumerDeps) outbox.Handler {
	return func(ctx context.Context, event outbox.Event) error {
		var payload orderPaidPayload
		if err := json.Unmarshal(event.Payload, &payload); err != nil {
			return fmt.Errorf("decoding order.paid: %w", err)
		}

		placedOrder, err := deps.Order.Get(ctx, payload.OrderID)
		if err != nil {
			return fmt.Errorf("reading paid order %s: %w", payload.OrderID, err)
		}
		if placedOrder.Kind != order.KindProduct {
			return nil
		}

		lines := make([]catalog.ClaimLine, len(placedOrder.Lines))
		for index, line := range placedOrder.Lines {
			lines[index] = catalog.ClaimLine{ProductModelID: line.ProductModelID, Quantity: line.Quantity}
		}
		_, err = deps.Catalog.ClaimUnits(ctx, catalog.ClaimInput{
			OrderID: payload.OrderID, CustomerID: payload.CustomerID, Lines: lines,
		})
		if errors.Is(err, catalog.ErrOutOfStock) {
			deps.Logger.Error("appliance store: stock ran out after payment — refunding",
				"order_id", payload.OrderID, "customer_id", payload.CustomerID)
			return deps.Ledger.RecordOutOfStockRefund(ctx, payload.OrderID, payload.CustomerID, placedOrder.Total)
		}
		if err != nil {
			return fmt.Errorf("claiming units for order %s: %w", payload.OrderID, err)
		}
		return nil
	}
}

// applianceInstallationServiceSlug names the seed's booking-and-installation service
// (db/seed.sql's Installation category) this consumer auto-books — resolved by slug at runtime
// (internal/catalog.GetActiveVariantForServiceSlug), never a hardcoded id, so a re-seeded
// database keeps resolving correctly.
const applianceInstallationServiceSlug = "appliance-installation"

// applianceSoldPayload mirrors internal/catalog's own applianceSoldEvent (unexported there — the
// wire contract, as above).
type applianceSoldPayload struct {
	OrderID           uuid.UUID `json:"order_id"`
	ProductUnitID     uuid.UUID `json:"product_unit_id"`
	ProductModelID    uuid.UUID `json:"product_model_id"`
	CustomerID        uuid.UUID `json:"customer_id"`
	SerialNumber      string    `json:"serial_number"`
	WarrantyExpiresAt time.Time `json:"warranty_expires_at"`
}

// handleApplianceSold auto-creates the delivery-and-installation booking for a just-claimed
// appliance: MANUAL assignment (the "appliance-installation" service, per ROADMAP.md:147 — an
// admin sees it and assigns; internal/dispatch's ListSearchingBookingsForDispatch only ever
// scoops up AUTO-mode bookings, so this one sits in SEARCHING for a human), at zero cost (already
// paid for as part of the appliance — booking.CreateInput.ProductUnitID's own doc), against
// product_unit_id (booking.CreateInput.ProductUnitID) — closing the warranty chain: a later
// repair on this serial is recognised as under warranty.
//
// Idempotent: booking.Service.ExistsForProductUnit is checked first, so a redelivered event
// never creates a second delivery booking for the same serial.
//
// THE ADDRESS: checkout (internal/order.Service.Checkout, since
// 00037_order_delivery_address.sql closed the gap the design doc originally flagged) now
// CAPTURES the delivery address the customer chose, and resolveDeliveryAddressID (below) uses
// it directly — never the customer's default saved address, which could be a different address
// entirely from the one they picked for THIS purchase. The customer's DEFAULT saved address is
// still consulted, but ONLY as a fallback for an order placed before that migration existed (or
// written by some future direct writer that forgot to set it) — see resolveDeliveryAddressID's
// own doc.
//
// THE FOUR FAILURE PATHS this cannot recover from automatically — no delivery address at all (an
// order with neither its own captured address nor a default saved one), no installation variant
// configured, booking.Create itself refusing (e.g. the address fails serviceability), or the
// immediate Confirm failing — are handled identically by failFulfilment (below): logged at ERROR
// with a short, stable, machine-filterable "reason" so they are distinguishable from a log line
// alone, AND recorded as a CRITICAL, acknowledgement-requiring alert against the order
// (internal/alert.Service.RecordFulfilmentFailure) so an operator actually sees "this paid order
// has no delivery booking" in the admin console rather than relying on someone grepping logs. The
// event is still acknowledged (returns nil, not retried forever) in every case — retrying cannot
// manufacture an address or a variant, and internal/outbox's at-least-once retry has no backoff
// ceiling.
func handleApplianceSold(deps ConsumerDeps) outbox.Handler {
	return func(ctx context.Context, event outbox.Event) error {
		var payload applianceSoldPayload
		if err := json.Unmarshal(event.Payload, &payload); err != nil {
			return fmt.Errorf("decoding appliance.sold: %w", err)
		}

		alreadyBooked, err := deps.Booking.ExistsForProductUnit(ctx, payload.ProductUnitID)
		if err != nil {
			return err
		}
		if alreadyBooked {
			return nil
		}

		placedOrder, err := deps.Order.Get(ctx, payload.OrderID)
		if err != nil {
			// A genuine read failure (or an order that vanished, which should never happen for an
			// order this event itself names) — worth retrying, not one of the four "ops must act"
			// causes below.
			return fmt.Errorf("reading order %s for its delivery address: %w", payload.OrderID, err)
		}

		deliveryAddressID, found, err := resolveDeliveryAddressID(ctx, deps, placedOrder, payload.CustomerID)
		if err != nil {
			return err
		}
		if !found {
			failFulfilment(ctx, deps, event.ID, payload.OrderID, "no_delivery_address", nil,
				"product_unit_id", payload.ProductUnitID, "customer_id", payload.CustomerID)
			return nil
		}

		variant, err := deps.Catalog.GetActiveVariantForServiceSlug(ctx, applianceInstallationServiceSlug)
		if err != nil {
			failFulfilment(ctx, deps, event.ID, payload.OrderID, "no_installation_variant", err,
				"product_unit_id", payload.ProductUnitID)
			return nil
		}

		productUnitID := payload.ProductUnitID
		created, err := deps.Booking.Create(ctx, booking.CreateInput{
			CustomerID: payload.CustomerID, AddressID: deliveryAddressID,
			VariantID: variant.ID, Quantity: 1, ProductUnitID: &productUnitID,
		})
		if errors.Is(err, booking.ErrProductUnitAlreadyBooked) {
			// C3 review IMPORTANT 3: the structural backstop (bookings_product_unit_id_unique_idx)
			// caught what ExistsForProductUnit's own check-then-act couldn't — a genuinely
			// concurrent redelivery that created the booking between our check and this insert.
			// That is success from THIS event's point of view (a booking for this serial exists),
			// not a failure, so it is logged at INFO, not ERROR, and is not "ops must act" at all.
			deps.Logger.Info("appliance store: delivery booking already exists for this unit (concurrent redelivery) — nothing to do",
				"order_id", payload.OrderID, "product_unit_id", payload.ProductUnitID)
			return nil
		}
		if err != nil {
			failFulfilment(ctx, deps, event.ID, payload.OrderID, "create_failed", err,
				"product_unit_id", payload.ProductUnitID)
			return nil
		}

		// CONFIRM immediately — system-acting-as-admin, the same nil-Actor/RoleAdmin shape
		// ops.StartSearch already uses — so it enters the assignment queue without waiting on a
		// payment step that does not exist for this booking (quoted total zero).
		if _, err := deps.Booking.Apply(ctx, created.BookingID, booking.ActionConfirm, booking.TransitionInput{
			Actor: nil, ActorRole: identity.RoleAdmin,
		}); err != nil {
			failFulfilment(ctx, deps, event.ID, payload.OrderID, "confirm_failed", err,
				"booking_id", created.BookingID)
			return nil
		}
		return nil
	}
}

// resolveDeliveryAddressID is the address handleApplianceSold books the delivery-and-install
// visit against. The address CAPTURED AT CHECKOUT (placedOrder.DeliveryAddressID) wins whenever
// it is set — that is the customer's own choice for THIS purchase, verified at checkout time to
// belong to them (internal/order.Service.Checkout). It falls back to the customer's DEFAULT
// saved address (internal/address.Service.List, default-first) only for an order that has none —
// in practice, one placed before 00037_order_delivery_address.sql existed. found=false means
// neither exists: nothing honest to put in bookings.address_id (NOT NULL), the one case this
// consumer still cannot recover from automatically.
func resolveDeliveryAddressID(ctx context.Context, deps ConsumerDeps, placedOrder order.Order, customerID uuid.UUID) (uuid.UUID, bool, error) {
	if placedOrder.DeliveryAddressID != nil {
		return *placedOrder.DeliveryAddressID, true, nil
	}
	addresses, err := deps.Address.List(ctx, customerID)
	if err != nil {
		return uuid.UUID{}, false, fmt.Errorf("listing addresses for customer %s: %w", customerID, err)
	}
	id, found := defaultAddressID(addresses)
	return id, found, nil
}

// failFulfilment is handleApplianceSold's one path for "ops must act by hand": it logs at ERROR
// with a short, stable, machine-filterable "reason" — so the four distinct causes (no delivery
// address, no installation variant, Create failed, Confirm failed) are recoverable from logs
// rather than lumped into one undifferentiated bucket, the C3 review's own minor finding — AND
// records a CRITICAL, acknowledgement-requiring alert against the order
// (internal/alert.Service.RecordFulfilmentFailure): a paid order with no delivery booking is
// worth an operator's attention in the admin console, not only a log line nobody reads.
// Recording the alert is best-effort — a failure to record it is itself logged, but never turns
// "ops must create this booking by hand" into a retried event, since retrying cannot fix any of
// these causes either way.
func failFulfilment(ctx context.Context, deps ConsumerDeps, sourceEventID, orderID uuid.UUID, reason string, cause error, logArgs ...any) {
	args := append([]any{"reason", reason, "order_id", orderID}, logArgs...)
	if cause != nil {
		args = append(args, "err", cause)
	}
	deps.Logger.Error("appliance store: cannot auto-create delivery booking; ops must create it by hand", args...)

	if alertErr := deps.Alert.RecordFulfilmentFailure(ctx, sourceEventID, orderID); alertErr != nil {
		deps.Logger.Error("appliance store: failed to record the fulfilment-failure alert",
			"err", alertErr, "order_id", orderID, "reason", reason)
	}
}

// defaultAddressID returns the customer's default address id. address.Service.List returns
// default-first (see that package's own doc), so a plain search here is a defensive
// double-check, not a re-implementation of that ordering rule.
func defaultAddressID(addresses []address.Address) (uuid.UUID, bool) {
	for _, candidate := range addresses {
		if candidate.IsDefault {
			return candidate.ID, true
		}
	}
	if len(addresses) > 0 {
		return addresses[0].ID, true
	}
	return uuid.UUID{}, false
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
