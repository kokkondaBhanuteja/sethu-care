package booking

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/kokkondaBhanuteja/sethu-care/internal/audit"
	"github.com/kokkondaBhanuteja/sethu-care/internal/flow"
	"github.com/kokkondaBhanuteja/sethu-care/internal/identity"
	"github.com/kokkondaBhanuteja/sethu-care/internal/money"
	"github.com/kokkondaBhanuteja/sethu-care/internal/storage"
	"github.com/kokkondaBhanuteja/sethu-care/internal/storage/sqlcgen"
	"github.com/kokkondaBhanuteja/sethu-care/internal/topics"
)

// NOTE ON PURITY. This file is the IMPURE half of the module — it may import pgx, a pool,
// context. The pure half (state.go, statemachine.go) may not, and depguard enforces that.
// The split is the point: Apply() below decides WHAT to persist by asking the pure
// machine, then persists it. The rules and their storage never mix.

// ErrBookingNotFound is returned when the id does not exist.
var ErrBookingNotFound = errors.New("booking: not found")

// Creation-time validation failures. These are the caller's fault (a 4xx), not ours.
var (
	ErrVariantNotFound = errors.New("booking: service variant not found")
	ErrVariantInactive = errors.New("booking: service variant is not active")
	ErrInvalidQuantity = errors.New("booking: quantity must be at least 1")
	ErrAddressNotFound = errors.New("booking: address not found")

	// ErrAreaNotServiceable means we do not cover the address's pincode. It is a 422: the
	// request is well-formed and the customer did nothing wrong, we simply do not go there.
	//
	// This gate is what keeps automated dispatch honest. Without it a booking outside coverage
	// reaches SEARCHING, finds no candidate, sits for the full dispatch timeout, auto-FAILs and
	// auto-issues a goodwill credit — with nobody in the loop to notice. Refusing at Create says
	// so while the customer is still on the address screen.
	ErrAreaNotServiceable = errors.New("booking: we do not serve this area yet")
)

// ErrProductUnitAlreadyBooked is slice C3's structural backstop (C3 review IMPORTANT 3):
// bookings_product_unit_id_unique_idx (00035_bookings_product_unit_unique.sql) refuses a second
// booking for the same product_unit_id. internal/app's appliance.sold consumer already checks
// ExistsForProductUnit first — a check-then-act guard, like every other idempotency check this
// slice ships — so this error is the database catching the race that guard cannot: two
// redeliveries of the same appliance.sold event, processed genuinely concurrently, could both
// pass ExistsForProductUnit before either commits. The consumer treats this identically to
// ExistsForProductUnit finding one already: log and move on, not a retry.
var ErrProductUnitAlreadyBooked = errors.New("booking: this product unit already has a delivery booking")

// ConflictError means someone moved this booking between our read and our write — the
// optimistic-lock CAS matched zero rows. The HTTP layer turns this into a 409.
//
// This is not a failure; it is the guard working. Two admins assigned the same booking,
// and this one lost the race. The booking is fine — it is just no longer where this caller
// thought it was.
type ConflictError struct {
	BookingID uuid.UUID
	Action    Action
}

func (conflict *ConflictError) Error() string {
	return fmt.Sprintf("booking %s was modified concurrently; %s did not apply", conflict.BookingID, conflict.Action)
}

// ScheduleConflictError means the assignment would double-book the technician — their
// [scheduled_for, scheduled_end) window overlaps another live job. This is the cross-row
// invariant that `version` cannot see (two different bookings, two different versions); the
// database's bookings_no_double_book EXCLUDE constraint (SQLSTATE 23P01) is the one that
// catches it. The HTTP layer turns this into a 409 — dispatch should pick a different
// technician or slot.
type ScheduleConflictError struct {
	BookingID    uuid.UUID
	TechnicianID *uuid.UUID
}

func (conflict *ScheduleConflictError) Error() string {
	return fmt.Sprintf("technician is already booked for that time window; booking %s not assigned", conflict.BookingID)
}

// ForbiddenError means the actor is not allowed to perform this action — either their role
// cannot do it at all, or it is not their booking to act on. The HTTP layer turns this into
// a 403.
type ForbiddenError struct {
	Role   identity.Role
	Action Action
	Reason string
}

func (forbidden *ForbiddenError) Error() string {
	return fmt.Sprintf("%s may not %s: %s", forbidden.Role, forbidden.Action, forbidden.Reason)
}

// customerCancelClosed decides whether a CUSTOMER's cancellation must be refused. Pure — `now` is
// a parameter — so the rule can be tested at any instant without sleeping and without a clock
// interface (the codebase has none; internal/rescue guards its windows the same way).
//
// THE RULE: refuse only when BOTH the deadline has passed AND a technician is committed.
//
// Booking-Workflow-Decisions D2 specifies a flat 60-second cutoff, and its rationale is
// twofold: give the customer a grace period, and stop them "cancelling after a technician has
// been assigned and is moving", which "wastes provider time and trust". D2 rests that flat cutoff
// on D3 — automated dispatch with distance-ranked widening rounds whose "total worst-case is
// under a minute", so that by second 61 a technician has genuinely been found or the booking has
// escalated.
//
// Slice 1 did not build that. There are no widening rounds (eligibility is a single city-scoped
// tier) and SETHU_DISPATCH_TIMEOUT defaults to ten minutes. Under a flat cutoff the customer's
// cancel affordance would therefore vanish at second 61 while the booking sits in SEARCHING with
// nobody assigned, no ETA on screen, no in-app support, and ESCALATE reserved to technicians —
// sealed into a booking with nothing to cancel against and no one to ask.
//
// So the deadline is kept as a FLOOR and paired with the commitment test that D2's own rationale
// names. The customer never gets less than D2's minute, even when dispatch assigns in three
// seconds; and they keep the affordance for as long as no technician is committed, because until
// then there is no provider time to waste. SEARCHING and ESCALATED both null technician_id
// (ApplyBookingTransition), so they stay cancellable without a special case.
//
// A NULL deadline means unrestricted: bookings predating the column must not lose the affordance
// mid-flight. Admin never reaches here — CanPerform lets admin through and the caller checks role.
// It is the ONE definition of the rule: the write guard in Apply and both read models call it,
// so the button the customer sees and the transition the server accepts can never disagree.
func customerCancelClosed(now time.Time, cancellableUntil *time.Time, technicianCommitted bool) bool {
	if cancellableUntil == nil || !technicianCommitted {
		return false
	}
	return !now.Before(*cancellableUntil)
}

// withoutCancel returns actions with CANCEL removed. Allocates a new slice rather than shuffling
// in place: the caller's slice may be shared with another read of the same booking.
func withoutCancel(actions []Action) []Action {
	remaining := make([]Action, 0, len(actions))
	for _, action := range actions {
		if action != ActionCancel {
			remaining = append(remaining, action)
		}
	}
	return remaining
}

// CancelWindowClosedError means the customer's own cancellation deadline has passed AND a
// technician is already committed to the job. It is deliberately NOT a ForbiddenError: the
// customer was permitted to do this a moment ago and nothing about their role changed, so the
// refusal is a conflict with the booking's current state, not an authorization failure. The HTTP
// layer turns it into a 409, matching rescue.UndoWindowClosedError.
type CancelWindowClosedError struct {
	BookingID uuid.UUID
	ClosedAt  time.Time
}

func (closed *CancelWindowClosedError) Error() string {
	return fmt.Sprintf("the cancellation window for booking %s closed at %s and a technician is assigned",
		closed.BookingID, closed.ClosedAt.Format(time.RFC3339))
}

// DefaultCancelWindow is how long after CONFIRM a customer may cancel unconditionally.
// Booking-Workflow-Decisions D2 sets it at one minute.
const DefaultCancelWindow = time.Minute

// Service is the only way to change a booking. It owns the bookings aggregate (ROADMAP
// §4.2): no other module writes these rows.
type Service struct {
	pool         *pgxpool.Pool
	flow         *flow.Controller // optional; serialises ASSIGN per technician. nil = no locking.
	cancelWindow time.Duration
	hours        operatingHours
	// discountResolver is optional (nil = no discount, see WithDiscountResolver). Asked exactly
	// once, inside Create.
	discountResolver DiscountResolver
}

// DiscountResolver resolves the discount a customer's OWN subscription earns them, in basis
// points (1000 = 10%, 10000 = 100%), at a given instant. `booking` OWNS this function type —
// depguard's cores-must-not-import-consumers forbids this package importing `subscription`
// directly, so the seam is a small type booking declares rather than an interface bound to any
// consumer's concrete type. `internal/subscription.Service.ResolveDiscountBps` has exactly this
// signature and is passed as a method value; no adapter shim is needed on either side.
//
// A resolver returning (0, nil) and a nil resolver must be indistinguishable to Create's caller:
// both mean full price. The resolver must NEVER be asked more than once per booking — see
// Create's comment on why the price is fixed at booking time.
type DiscountResolver func(ctx context.Context, customerID uuid.UUID, now time.Time) (discountBps int32, err error)

// WithDiscountResolver wires a customer's subscription discount into Create's price hook.
//
// ABSENT MEANS NO DISCOUNT. Every existing NewService call site — every test harness, the
// OpenAPI spec generator (which registers operations against services with no domain
// dependencies wired at all) — must keep compiling and pricing at full list, unchanged. A nil
// discountResolver is therefore not a degraded mode to guard against; it is the default this
// whole package shipped with before subscriptions existed, and Create's nil check preserves it
// exactly.
func WithDiscountResolver(resolver DiscountResolver) Option {
	return func(service *Service) {
		service.discountResolver = resolver
	}
}

// Option configures a Service.
type Option func(*Service)

// WithFlow gives the service a Redis flow controller so ASSIGN serialises per technician (cutting
// contention on the no-double-book constraint). Optional — without it, the constraint alone guards.
func WithFlow(controller *flow.Controller) Option {
	return func(service *Service) { service.flow = controller }
}

// WithCancelWindow overrides how long a customer may cancel unconditionally after CONFIRM.
// A non-positive duration is ignored rather than honoured: a misconfigured zero must not mean
// every booking is born uncancellable.
func WithCancelWindow(window time.Duration) Option {
	return func(service *Service) {
		if window > 0 {
			service.cancelWindow = window
		}
	}
}

func NewService(pool *pgxpool.Pool, opts ...Option) *Service {
	service := &Service{pool: pool, cancelWindow: DefaultCancelWindow, hours: alwaysOpen()}
	for _, opt := range opts {
		opt(service)
	}
	return service
}

// CreateInput is a request to place a booking.
//
// The caller supplies the variant (not a price — the price comes from the catalog) and the
// service is derived from the variant, so a booking can never be priced by the client or
// reference a variant belonging to another service.
type CreateInput struct {
	CustomerID uuid.UUID
	AddressID  uuid.UUID
	VariantID  uuid.UUID
	Quantity   int32
	// ProductUnitID is slice C3's appliance-delivery seam
	// (docs/superpowers/specs/2026-08-01-appliance-store-design.md): nil for every booking a
	// customer places themselves (unchanged behaviour). When set — only by internal/app's
	// appliance.sold consumer, auto-creating the delivery-and-installation booking for a just-
	// sold appliance — Create skips subscription pricing entirely and books this visit at ZERO,
	// because the customer already paid for delivery+install as part of the appliance's price;
	// there is no second payment step, the same way a warranty repair (quoted total zero) has
	// none. bookings.product_unit_id is stamped from this field, closing the warranty chain: a
	// later repair booking against the same serial is recognised as under warranty.
	ProductUnitID *uuid.UUID
}

// Created is what Create returns: enough to drive the next step.
type Created struct {
	BookingID uuid.UUID
	OrderID   uuid.UUID
	State     State
	// QuotedTotal is what the customer actually pays — the discounted amount when a subscription
	// applied, otherwise equal to ListTotal.
	QuotedTotal money.Money
	// ListTotal is the pre-discount price, always recorded even when it equals QuotedTotal (a
	// customer with no subscription), so the checkout screen can decide for itself whether there
	// is anything to show struck through — never the other way around.
	ListTotal money.Money
}

// Create places a booking: an order (the purchase), a booking (the visit) in DRAFT, its
// single item, and a booking.created outbox event — all in ONE transaction.
//
// In P0 an order and its single booking are born together, because §4.6's invariant is
// one-order-one-booking. So this creation path lives in the booking service. When P3 splits
// purchase from visit (a cart of several services fanning out to several bookings), order
// creation moves to an order service and this composes with it — but the seam (a separate
// orders row that money attaches to) is already here.
func (service *Service) Create(ctx context.Context, in CreateInput) (Created, error) {
	if in.Quantity < 1 {
		return Created{}, ErrInvalidQuantity
	}
	// Closed-for-the-night is checked before the transaction opens: it depends on nothing in the
	// database, and there is no reason to take a connection to refuse.
	if !service.hours.admits(time.Now()) {
		return Created{}, &OutsideOperatingHoursError{
			OpensAtMinute:  service.hours.openMinute,
			ClosesAtMinute: service.hours.closeMinute,
		}
	}

	var out Created
	err := storage.InTx(ctx, service.pool, func(tx pgx.Tx) error {
		queries := sqlcgen.New(tx)

		// COVERAGE FIRST. Checked before the variant so a customer outside our area is told the
		// honest reason rather than something about the service they picked. No row means the
		// address id is bad, which is a different error — reporting it as "we don't serve your
		// area" would tell someone their neighbourhood is uncovered over a typo'd id.
		serviceable, err := queries.IsAddressServiceable(ctx, in.AddressID)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrAddressNotFound
		}
		if err != nil {
			return fmt.Errorf("checking serviceability: %w", err)
		}
		if !serviceable {
			return ErrAreaNotServiceable
		}

		variant, err := queries.GetServiceVariant(ctx, in.VariantID)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrVariantNotFound
		}
		if err != nil {
			return fmt.Errorf("reading variant: %w", err)
		}
		if !variant.IsActive {
			return ErrVariantInactive
		}

		// The total is computed here, in Money, never taken from the client.
		listTotal := variant.BasePricePaise.Mul(int(in.Quantity))

		// THE SUBSCRIPTION DISCOUNT HOOK. Resolved exactly ONCE, right here, from the customer's
		// OWN subscription — never from anything the caller sent, and never re-resolved later: if
		// the subscription lapses while this job is still open, the customer still pays what they
		// were quoted at this instant (see internal/subscription's CLAUDE.md for the full rule).
		//
		// A nil discountResolver (the default — see WithDiscountResolver) and a resolver that
		// returns (0, nil) must be indistinguishable: both leave lineTotal equal to listTotal, so a
		// non-member's booking is byte-for-byte identical to what this package produced before
		// subscriptions existed.
		//
		// ProductUnitID short-circuits this entirely (see CreateInput.ProductUnitID's doc): the
		// delivery-and-install booking for a just-sold appliance is bundled into what the customer
		// already paid at checkout, so both totals are forced to zero regardless of the variant's
		// price or any subscription — the same "quoted total zero, no payment step" shape a
		// warranty repair already has (ROADMAP §6).
		lineTotal := listTotal
		if in.ProductUnitID != nil {
			listTotal = money.FromPaise(0)
			lineTotal = money.FromPaise(0)
		} else if service.discountResolver != nil {
			discountBps, err := service.discountResolver(ctx, in.CustomerID, time.Now())
			if err != nil {
				return fmt.Errorf("resolving subscription discount: %w", err)
			}
			discounted, err := listTotal.Discount(discountBps)
			if err != nil {
				return fmt.Errorf("applying subscription discount: %w", err)
			}
			lineTotal = discounted
		}

		orderID, err := queries.CreateOrder(ctx, sqlcgen.CreateOrderParams{
			CustomerID: in.CustomerID,
			// The order (and the booking_item below) carry what the customer actually pays — the
			// DISCOUNTED total — so payment collection has one number to match against. The
			// pre-discount price lives ONLY on bookings.list_total_paise; see that column's comment.
			TotalPaise: lineTotal,
		})
		if err != nil {
			return fmt.Errorf("creating order: %w", err)
		}

		booking, err := queries.CreateBooking(ctx, sqlcgen.CreateBookingParams{
			OrderID:          orderID,
			CustomerID:       in.CustomerID,
			AddressID:        in.AddressID,
			ProductUnitID:    in.ProductUnitID,
			QuotedTotalPaise: lineTotal,
			ListTotalPaise:   listTotal,
			DurationMinutes:  variant.EstimatedMinutes,
		})
		if storage.IsSQLState(err, storage.SQLStateUniqueViolation) && in.ProductUnitID != nil {
			// bookings_product_unit_id_unique_idx (00035) — see ErrProductUnitAlreadyBooked's own
			// doc. Guarded on ProductUnitID != nil so an unrelated unique-violation (there is none
			// else on this insert today, but a future one should not silently misreport as this)
			// cannot be misattributed.
			return ErrProductUnitAlreadyBooked
		}
		if err != nil {
			return fmt.Errorf("creating booking: %w", err)
		}

		if err := queries.CreateBookingItem(ctx, sqlcgen.CreateBookingItemParams{
			BookingID:      booking.ID,
			ServiceID:      variant.ServiceID,
			VariantID:      in.VariantID,
			Quantity:       in.Quantity,
			LineTotalPaise: lineTotal,
		}); err != nil {
			return fmt.Errorf("creating booking item: %w", err)
		}

		payload, err := json.Marshal(createdEvent{
			BookingID:        booking.ID,
			OrderID:          orderID,
			CustomerID:       in.CustomerID,
			QuotedTotalPaise: lineTotal.Paise(),
		})
		if err != nil {
			return fmt.Errorf("marshalling booking.created: %w", err)
		}
		if err := queries.InsertOutboxEvent(ctx, sqlcgen.InsertOutboxEventParams{
			AggregateType: "booking",
			AggregateID:   booking.ID,
			EventType:     topics.BookingCreated.String(),
			Payload:       payload,
		}); err != nil {
			return fmt.Errorf("writing booking.created: %w", err)
		}

		state, err := ParseState(booking.State)
		if err != nil {
			return err
		}
		out = Created{BookingID: booking.ID, OrderID: orderID, State: state, QuotedTotal: lineTotal, ListTotal: listTotal}
		return nil
	})

	if err != nil {
		return Created{}, err
	}
	return out, nil
}

// auditBookingState is the before/after snapshot recorded in audit_logs for a booking transition.
type auditBookingState struct {
	State        string     `json:"state"`
	TechnicianID *uuid.UUID `json:"technician_id,omitempty"`
}

type createdEvent struct {
	BookingID        uuid.UUID `json:"booking_id"`
	OrderID          uuid.UUID `json:"order_id"`
	CustomerID       uuid.UUID `json:"customer_id"`
	QuotedTotalPaise int64     `json:"quoted_total_paise"`
}

// View is a read of a booking's current position, for the GET endpoint and callers that
// need to know what to do next.
type View struct {
	ID    uuid.UUID
	State State
	// CustomerID and TechnicianID are the parties GetFor authorises against. CustomerID is not
	// served to clients — it exists so the ownership decision is made from the row itself
	// rather than from a second query the caller might forget.
	CustomerID   uuid.UUID
	TechnicianID *uuid.UUID
	QuotedTotal  money.Money
	// ListTotal is the pre-discount price — see Created.ListTotal for why it is always populated,
	// not only when it differs from QuotedTotal.
	ListTotal money.Money
	// CancellableUntil is the customer's cancellation deadline, served so the app renders the
	// countdown from the server's clock rather than its own. nil means no deadline was ever
	// stamped, which reads as unrestricted — see customerCancelClosed.
	CancellableUntil *time.Time
	AllowedActions   []Action
}

// ExistsForProductUnit reports whether ANY booking already carries this product_unit_id — slice
// C3's appliance.sold consumer uses it as the idempotency guard before auto-creating the
// delivery-and-install booking, so a redelivered event does not create a second one for the same
// serial.
func (service *Service) ExistsForProductUnit(ctx context.Context, productUnitID uuid.UUID) (bool, error) {
	exists, err := sqlcgen.New(service.pool).BookingExistsForProductUnit(ctx, &productUnitID)
	if err != nil {
		return false, fmt.Errorf("checking booking for product unit %s: %w", productUnitID, err)
	}
	return exists, nil
}

// Get reads a booking and the actions currently legal on it.
func (service *Service) Get(ctx context.Context, bookingID uuid.UUID) (View, error) {
	row, err := sqlcgen.New(service.pool).GetBooking(ctx, bookingID)
	if errors.Is(err, pgx.ErrNoRows) {
		return View{}, ErrBookingNotFound
	}
	if err != nil {
		return View{}, fmt.Errorf("reading booking: %w", err)
	}
	state, err := ParseState(row.State)
	if err != nil {
		return View{}, err
	}
	return View{
		ID:               row.ID,
		State:            state,
		CustomerID:       row.CustomerID,
		TechnicianID:     row.TechnicianID,
		QuotedTotal:      row.QuotedTotalPaise,
		ListTotal:        row.ListTotalPaise,
		CancellableUntil: timePointer(row.CancellableUntil),
		AllowedActions:   AllowedActions(state),
	}, nil
}

// withoutClosedCancel removes CANCEL from a CUSTOMER's advertised actions once their window has
// closed on a committed job.
//
// It lives here and not in AllowedActions because AllowedActions is pure and clockless by rule
// (depguard denies `time` in statemachine.go — a transition that depends on the clock cannot be
// tested exhaustively). This is also why the filter is applied in the role-aware reads rather
// than in Get: Get has no actor, and admin must keep CANCEL forever.
//
// Without this the app would render a cancel button, driven off allowed_actions, that always
// returns 409 — the state machine says CANCEL is legal from ASSIGNED, and only the guard in
// Apply knows otherwise.
func (view View) withoutClosedCancel(now time.Time, role identity.Role) View {
	if role != identity.RoleCustomer {
		return view
	}
	if customerCancelClosed(now, view.CancellableUntil, view.TechnicianID != nil) {
		view.AllowedActions = withoutCancel(view.AllowedActions)
	}
	return view
}

// GetFor reads a booking on behalf of a specific actor, refusing anyone who is not a party to
// it. `Get` filters by id alone, so every caller that serves a booking to a client must come
// through here instead — otherwise any authenticated user can read any booking by guessing a
// UUID, and the widened payload carries the customer's address and the technician's identity.
//
// The rule matches the one the photo and payment endpoints already apply
// (`httpapi.mayViewBooking`): admin sees everything, a customer sees their own, an assigned
// technician sees the job they are on. It takes an identity.Role rather than an auth.AuthedUser
// because this package must not depend on the transport's auth types.
func (service *Service) GetFor(ctx context.Context, bookingID, actorID uuid.UUID, role identity.Role) (View, error) {
	view, err := service.Get(ctx, bookingID)
	if err != nil {
		return View{}, err
	}
	if !view.visibleTo(actorID, role) {
		// Deliberately a 403 on a booking that exists rather than a 404: the caller already
		// proved they hold a valid session, and pretending the record is absent would make an
		// ownership bug indistinguishable from a bad id in the logs.
		return View{}, &ForbiddenError{Role: role, Reason: "not a party to this booking"}
	}
	return view.withoutClosedCancel(time.Now(), role), nil
}

func (view View) visibleTo(actorID uuid.UUID, role identity.Role) bool {
	switch role {
	case identity.RoleAdmin:
		return true
	case identity.RoleCustomer:
		return actorID == view.CustomerID
	case identity.RoleTechnician:
		return view.TechnicianID != nil && actorID == *view.TechnicianID
	default:
		return false
	}
}

// Summary is a booking as it appears in a customer's history.
type Summary struct {
	BookingID    uuid.UUID
	State        State
	ServiceName  string
	City         string
	ScheduledFor *time.Time
	QuotedTotal  money.Money
	CreatedAt    time.Time
	// TechnicianName is "" until dispatch assigns someone, and again after a reassignment nulls the
	// column. PaymentStatus is "" until a collection exists, which is after completion.
	//
	// Both live on the SUMMARY so the customer's history list can say who is coming and whether a
	// booking is paid without fetching the detail and the payment for every row — 2N+1 requests for one
	// screen, on a phone.
	TechnicianName string
	PaymentStatus  string
}

// ListForCustomer returns a customer's own bookings, newest first.
func (service *Service) ListForCustomer(ctx context.Context, customerID uuid.UUID) ([]Summary, error) {
	rows, err := sqlcgen.New(service.pool).ListCustomerBookings(ctx, customerID)
	if err != nil {
		return nil, fmt.Errorf("listing customer bookings: %w", err)
	}
	summaries := make([]Summary, len(rows))
	for index, row := range rows {
		state, err := ParseState(row.State)
		if err != nil {
			return nil, err
		}
		summaries[index] = Summary{
			BookingID:      row.ID,
			State:          state,
			ServiceName:    row.ServiceName,
			City:           row.City,
			ScheduledFor:   timePointer(row.ScheduledFor),
			QuotedTotal:    row.QuotedTotalPaise,
			CreatedAt:      row.CreatedAt.Time,
			TechnicianName: row.TechnicianName,
			PaymentStatus:  row.PaymentStatus,
		}
	}
	return summaries, nil
}

// Job is one of a technician's active jobs, with the on-site context and the actions THIS
// technician may take next (legal-from-state ∩ permitted-for-technician).
type Job struct {
	BookingID      uuid.UUID
	State          State
	AllowedActions []Action
	CustomerName   string
	CustomerPhone  string
	ServiceName    string
	Line1          string
	City           string
	Pincode        string
	Lat            float64
	Lng            float64
	ScheduledFor   *time.Time
	QuotedTotal    money.Money
}

// ListForTechnician returns the active jobs assigned to a technician, each annotated with the
// actions they can take right now — so the app shows exactly the buttons that will work.
//
// NOTE: this joins across users/services/addresses for display. It is a read-only denormalised
// view; the write ownership of those aggregates stays with their modules (ROADMAP §4.2).
func (service *Service) ListForTechnician(ctx context.Context, technicianID uuid.UUID) ([]Job, error) {
	rows, err := sqlcgen.New(service.pool).ListTechnicianJobs(ctx, &technicianID)
	if err != nil {
		return nil, fmt.Errorf("listing technician jobs: %w", err)
	}
	jobs := make([]Job, len(rows))
	for index, row := range rows {
		state, err := ParseState(row.State)
		if err != nil {
			return nil, err
		}
		jobs[index] = Job{
			BookingID:      row.ID,
			State:          state,
			AllowedActions: technicianActions(state),
			CustomerName:   row.CustomerName,
			CustomerPhone:  row.CustomerPhone,
			ServiceName:    row.ServiceName,
			Line1:          row.Line1,
			City:           row.City,
			Pincode:        row.Pincode,
			Lat:            row.Lat,
			Lng:            row.Lng,
			ScheduledFor:   timePointer(row.ScheduledFor),
			QuotedTotal:    row.QuotedTotalPaise,
		}
	}
	return jobs, nil
}

// JobForTechnician reads ONE job as its assigned technician sees it, whatever state it is in.
//
// ListForTechnician filters more narrowly: active work (ASSIGNED through AWAITING_COMPLETION) plus
// anything COMPLETED today, so a technician can still reach a job's address, notes and photos when
// the customer rings back an hour later — it does NOT drop off the moment it completes. This
// reads more broadly still: ANY state, including a job completed days ago, cancelled, or failed, so
// a technician opening an old SMS link gets a calm read-only summary, not an empty screen. What is
// actionable is decided by AllowedActions, which will be empty for a terminal booking — the
// visibility and the permission are separate questions, and conflating them is what produces a
// page that looks broken.
//
// ErrBookingNotFound covers "no such booking" and "not this technician's booking" alike; the
// caller is holding a link, and distinguishing the two would let them probe.
func (service *Service) JobForTechnician(ctx context.Context, bookingID, technicianID uuid.UUID) (Job, error) {
	row, err := sqlcgen.New(service.pool).GetTechnicianJob(ctx, sqlcgen.GetTechnicianJobParams{
		BookingID:    bookingID,
		TechnicianID: &technicianID,
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return Job{}, ErrBookingNotFound
	}
	if err != nil {
		return Job{}, fmt.Errorf("reading technician job: %w", err)
	}
	state, err := ParseState(row.State)
	if err != nil {
		return Job{}, err
	}
	return Job{
		BookingID:      row.ID,
		State:          state,
		AllowedActions: technicianActions(state),
		CustomerName:   row.CustomerName,
		CustomerPhone:  row.CustomerPhone,
		ServiceName:    row.ServiceName,
		Line1:          row.Line1,
		City:           row.City,
		Pincode:        row.Pincode,
		Lat:            row.Lat,
		Lng:            row.Lng,
		ScheduledFor:   timePointer(row.ScheduledFor),
		QuotedTotal:    row.QuotedTotalPaise,
	}, nil
}

// technicianActions is the legal-from-here actions a TECHNICIAN is allowed to perform.
func technicianActions(state State) []Action {
	permitted := make([]Action, 0, 2)
	for _, action := range AllowedActions(state) {
		if CanPerform(identity.RoleTechnician, action) {
			permitted = append(permitted, action)
		}
	}
	return permitted
}

func timePointer(timestamp pgtype.Timestamptz) *time.Time {
	if !timestamp.Valid {
		return nil
	}
	return &timestamp.Time
}

// TransitionInput carries everything a transition might need beyond the action itself.
type TransitionInput struct {
	// Actor is who performed this. Nil for transitions the system made on its own — a nil
	// actor skips the ownership check (the system is trusted) but still obeys the role rule.
	Actor *uuid.UUID
	// ActorRole is the actor's role, used for authorization (see CanPerform).
	ActorRole identity.Role
	// AssignTechnician is set only for ASSIGN; ignored otherwise.
	AssignTechnician *uuid.UUID
	// Guard, if set, runs inside the transaction after authorization and before the state
	// change. If it returns an error, NOTHING is written — the transaction rolls back. This is
	// how VERIFY_START / VERIFY_COMPLETION gate on the dual OTP: the code check and the state
	// change are one atomic step, so you can never spend an OTP without advancing the booking,
	// nor advance without a valid code.
	Guard func(context.Context, pgx.Tx) error
	// PaymentMethod is carried into the booking.completed event (UPI/CASH/ONLINE) so the
	// ledger consumer knows how the customer paid. Only meaningful for VERIFY_COMPLETION.
	PaymentMethod string
	// Meta, when set, is recorded verbatim on the booking_events row (it must be a JSON
	// object). Nil records the empty object, exactly as before. This is how the admin
	// rescue console attaches its diagnostics — redispatch parameters, the admin-verified
	// completion marker — to the transition that carried them.
	Meta []byte
	// ExpectedVersion, when set, tightens the optimistic CAS to the version the CALLER read
	// rather than the fresh row: if the record moved since the caller looked at it, the
	// transition refuses with ConflictError instead of applying against the newer state.
	// This is the admin console's stale-version guard (its mutations echo the version back).
	ExpectedVersion *int64
}

// authorize enforces both halves of access control: the role may perform the action at all
// (CanPerform), AND the actor owns this booking. ADMIN and system (nil actor) bypass
// ownership; a customer may only touch their own booking; a technician only a job assigned
// to them.
func authorize(in TransitionInput, bookingRow sqlcgen.GetBookingRow, action Action) error {
	if !CanPerform(in.ActorRole, action) {
		return &ForbiddenError{Role: in.ActorRole, Action: action, Reason: "role is not permitted to perform this action"}
	}
	if in.ActorRole == identity.RoleAdmin || in.Actor == nil {
		return nil
	}
	switch in.ActorRole {
	case identity.RoleCustomer:
		if bookingRow.CustomerID != *in.Actor {
			return &ForbiddenError{Role: in.ActorRole, Action: action, Reason: "not your booking"}
		}
	case identity.RoleTechnician:
		if bookingRow.TechnicianID == nil || *bookingRow.TechnicianID != *in.Actor {
			return &ForbiddenError{Role: in.ActorRole, Action: action, Reason: "booking is not assigned to you"}
		}
	case identity.RoleAdmin:
		// Unreachable: admin returned above. Named so the exhaustive linter is satisfied and
		// a new role cannot be added without deciding its ownership rule here.
	}
	return nil
}

// Apply moves a booking through one transition, atomically.
//
// In ONE transaction it: reads the current (state, version); asks the PURE state machine
// whether the action is legal from there; compare-and-swaps the new state (guarded by
// version); appends an immutable booking_events row; and, when the transition has a
// published event (ROADMAP §8), inserts an outbox row. Either all of that lands or none of
// it does.
//
// Returns the new state, or:
//   - *IllegalTransitionError — the action is not legal from the current state (nothing written)
//   - *ConflictError          — someone else moved the booking first (nothing written)
//   - ErrBookingNotFound      — no such booking
func (service *Service) Apply(ctx context.Context, bookingID uuid.UUID, action Action, in TransitionInput) (State, error) {
	var newState State

	// Serialise ASSIGN per technician so two dispatches for the same tech don't both do the work
	// and race to the no-double-book constraint. Best-effort: a lock timeout or Redis being absent
	// just means we proceed — the EXCLUDE constraint is the actual guarantee, so the loser still
	// gets a clean ScheduleConflictError. Held only across this one transition.
	if action == ActionAssign && in.AssignTechnician != nil && service.flow != nil {
		release, _, err := service.flow.LockWait(ctx, "assign:tech:"+in.AssignTechnician.String(), 5*time.Second, 2*time.Second)
		if err != nil {
			return "", err
		}
		defer release()
	}

	err := storage.InTx(ctx, service.pool, func(tx pgx.Tx) error {
		queries := sqlcgen.New(tx)

		bookingRow, err := queries.GetBooking(ctx, bookingID)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrBookingNotFound
		}
		if err != nil {
			return fmt.Errorf("reading booking: %w", err)
		}

		// AUTHORIZE before anything else, and before the pure legality check — an
		// unauthorized caller should not even learn whether the transition was legal.
		if err := authorize(in, bookingRow, action); err != nil {
			return err
		}

		// THE CANCEL WINDOW. Role-and-time, so it cannot live in CanPerform (pure, role-only) or
		// in the state machine (pure, clockless). Read from the row this transaction just loaded,
		// never from anything the caller sent — a client-supplied deadline would reopen the exact
		// gap ExpectedVersion exists to close.
		if action == ActionCancel && in.ActorRole == identity.RoleCustomer {
			deadline := timePointer(bookingRow.CancellableUntil)
			if customerCancelClosed(time.Now(), deadline, bookingRow.TechnicianID != nil) {
				return &CancelWindowClosedError{BookingID: bookingID, ClosedAt: *deadline}
			}
		}

		// GUARD runs in this transaction (the OTP check for VERIFY_* actions). A failure here
		// rolls back everything: no OTP consumed, no state change.
		if in.Guard != nil {
			if err := in.Guard(ctx, tx); err != nil {
				return err
			}
		}

		from, err := ParseState(bookingRow.State)
		if err != nil {
			// The database holds a state Go does not know. This should be impossible —
			// ParseState guards every write path — so if it happens, something bypassed us.
			return fmt.Errorf("booking %s is in an unknown state: %w", bookingID, err)
		}

		// The caller pinned the version they read. A mismatch means the record moved under
		// them — refuse before the pure decision, exactly as the CAS below would.
		if in.ExpectedVersion != nil && *in.ExpectedVersion != bookingRow.Version {
			return &ConflictError{BookingID: bookingID, Action: action}
		}

		// THE PURE DECISION. No I/O. If this rejects, we have written nothing.
		to, err := Apply(from, action)
		if err != nil {
			return err
		}

		// THE COMPARE-AND-SWAP. version is the guard: zero rows means someone raced us.
		rows, err := queries.ApplyBookingTransition(ctx, sqlcgen.ApplyBookingTransitionParams{
			ToState:      string(to),
			TechnicianID: in.AssignTechnician,
			// Gated on the ACTION, not the destination state: RESCHEDULED re-enters CONFIRMED
			// via RESUME, and that must not mint the customer a second cancellation window.
			StampCancelWindow:   action == ActionConfirm,
			CancelWindowSeconds: int32(service.cancelWindow.Seconds()),
			ID:                  bookingID,
			ExpectedVersion:     bookingRow.Version,
		})
		if err != nil {
			// The cross-row schedule guard: assigning this technician would overlap another live
			// job (bookings_no_double_book). Surface it as a clean 409, not a 500.
			if storage.IsSQLState(err, storage.SQLStateExclusionViolation) {
				return &ScheduleConflictError{BookingID: bookingID, TechnicianID: in.AssignTechnician}
			}
			return fmt.Errorf("applying transition: %w", err)
		}
		if rows == 0 {
			return &ConflictError{BookingID: bookingID, Action: action}
		}

		// APPEND-ONLY, same transaction. The log can never disagree with the row above.
		eventMeta := in.Meta
		if len(eventMeta) == 0 {
			eventMeta = []byte("{}")
		}
		if err := queries.InsertBookingEvent(ctx, sqlcgen.InsertBookingEventParams{
			BookingID:   bookingID,
			FromState:   string(from),
			Action:      string(action),
			ToState:     string(to),
			ActorUserID: in.Actor,
			Meta:        eventMeta,
		}); err != nil {
			return fmt.Errorf("writing booking event: %w", err)
		}

		// AUDIT, same transaction: who moved this booking, from where to where. booking_events is
		// the state ledger; this adds the actor + before/after in the one place every business
		// mutation is audited. Actor nil (an outbox-driven transition) is recorded as a system actor.
		if err := audit.Record(ctx, tx, audit.Entry{
			ActorUserID: in.Actor,
			Action:      string(action),
			EntityType:  "booking",
			EntityID:    bookingID,
			Before:      auditBookingState{State: string(from)},
			After:       auditBookingState{State: string(to), TechnicianID: in.AssignTechnician},
		}); err != nil {
			return fmt.Errorf("writing audit log: %w", err)
		}

		// THE OUTBOX. Only transitions with a published event (§8) get a row. The event
		// lands in this same transaction, so it cannot be lost if we crash after commit.
		if eventType, ok := publishedEventFor(action); ok {
			payload, err := json.Marshal(transitionEvent{
				BookingID:     bookingID,
				From:          from,
				Action:        action,
				To:            to,
				PaymentMethod: in.PaymentMethod,
			})
			if err != nil {
				return fmt.Errorf("marshalling outbox payload: %w", err)
			}
			if err := queries.InsertOutboxEvent(ctx, sqlcgen.InsertOutboxEventParams{
				AggregateType: "booking",
				AggregateID:   bookingID,
				EventType:     eventType.String(),
				Payload:       payload,
			}); err != nil {
				return fmt.Errorf("writing outbox event: %w", err)
			}
		}

		newState = to
		return nil
	})

	if err != nil {
		return "", err
	}
	return newState, nil
}

type transitionEvent struct {
	BookingID     uuid.UUID `json:"booking_id"`
	From          State     `json:"from"`
	Action        Action    `json:"action"`
	To            State     `json:"to"`
	PaymentMethod string    `json:"payment_method,omitempty"`
}

// publishedEventFor maps an action to its ROADMAP §8 event name, or (,"false") when the
// transition has no published event yet.
//
// GO LESSON — this switch is watched by the `exhaustive` linter. Add a 14th Action and the
// build fails here until you decide, explicitly, whether it publishes an event. That is the
// enum safety we bought back (ROADMAP §7a) doing real work: it will not let a new action
// quietly slip through with no notification.
//
// KNOWN GAP, surfaced not hidden: CANCEL and RESCHEDULE have no §8 event, so a cancelled
// booking currently notifies nobody. §8 is the P0 catalog; booking.cancelled /
// booking.rescheduled must be ADDED to it (and to this switch) before those flows ship.
func publishedEventFor(action Action) (topics.EventName, bool) {
	switch action {
	case ActionConfirm:
		return topics.BookingConfirmed, true
	case ActionAssign:
		return topics.BookingAssigned, true
	case ActionDepart:
		return topics.TechnicianEnRoute, true
	case ActionArrive:
		return topics.TechnicianArrived, true
	case ActionVerifyStart:
		return topics.BookingStarted, true
	case ActionVerifyCompletion:
		return topics.BookingCompleted, true
	case ActionEscalate:
		return topics.BookingEscalated, true
	case ActionFail:
		return topics.BookingFailed, true
	case ActionRequestCompletion:
		// Not in the original §8 catalog, added here: it triggers issuing the completion OTP
		// (the technician says the work is done; the customer gets a code to confirm it).
		return topics.BookingAwaitingCompletion, true
	case ActionCancel:
		return topics.BookingCancelled, true
	case ActionReschedule:
		return topics.BookingRescheduled, true
	case ActionSearch, ActionResume:
		return "", false
	}
	return "", false
}
