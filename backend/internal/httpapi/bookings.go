// Package httpapi is the transport layer: it turns HTTP requests into domain-service calls
// and domain results (and errors) back into HTTP. It holds no business rules — those live in
// the domain packages. huma turns the typed operations here into the OpenAPI contract the
// mobile client is generated from.
package httpapi

import (
	"context"
	"log/slog"
	"net/http"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/google/uuid"

	"github.com/kokkondaBhanuteja/sethu-care/internal/audit"
	"github.com/kokkondaBhanuteja/sethu-care/internal/booking"
	"github.com/kokkondaBhanuteja/sethu-care/internal/flow"
	"github.com/kokkondaBhanuteja/sethu-care/internal/identity"
	"github.com/kokkondaBhanuteja/sethu-care/internal/ledger"
	"github.com/kokkondaBhanuteja/sethu-care/internal/reviews"
	"github.com/kokkondaBhanuteja/sethu-care/internal/verification"
)

// Handler wires the booking HTTP operations to the domain services.
type Handler struct {
	bookings     *booking.Service
	verification *verification.Service
	reviews      *reviews.Service
	// audit backs the DURABLE half of Idempotency-Key dedupe. Required, not optional: without it
	// a replayed key would create a second booking.
	audit *audit.Service
	// flow only serialises simultaneous requests carrying one key. Optional — Redis may be absent.
	flow *flow.Controller
	log  *slog.Logger
}

func New(bookings *booking.Service, verifier *verification.Service, reviewer *reviews.Service, auditor *audit.Service, control *flow.Controller, log *slog.Logger) *Handler {
	return &Handler{bookings: bookings, verification: verifier, reviews: reviewer, audit: auditor, flow: control, log: log}
}

// RegisterHuma mounts the booking operations. The authorization rule for each is declared right
// at the route: creating a booking and reviewing require CUSTOMER; the job view requires
// TECHNICIAN; reading and transitioning require only authentication — the per-action role and
// ownership rules live in booking.Apply, because they depend on the booking and its owner.
func (handler *Handler) RegisterHuma(api huma.API) {
	huma.Register(api, huma.Operation{
		OperationID: "createBooking", Method: http.MethodPost, Path: "/bookings",
		Summary: "Create a booking", Tags: []string{"Bookings"}, DefaultStatus: http.StatusCreated,
		Security: bearerSecurity(), Metadata: roleMetadata(identity.RoleCustomer),
	}, handler.create)
	huma.Register(api, huma.Operation{
		OperationID: "getBooking", Method: http.MethodGet, Path: "/bookings/{id}",
		Summary: "Get a booking", Tags: []string{"Bookings"},
		Security: bearerSecurity(),
	}, handler.get)
	huma.Register(api, huma.Operation{
		OperationID: "transitionBooking", Method: http.MethodPost, Path: "/bookings/{id}/transitions",
		Summary: "Apply a state transition to a booking", Tags: []string{"Bookings"},
		Security: bearerSecurity(),
		// Reachable by a technician's SMS job link, scoped to that link's own booking.
		Metadata: jobLinkMetadata(jobScopeBooking),
	}, handler.transition)
	huma.Register(api, huma.Operation{
		OperationID: "listMyBookings", Method: http.MethodGet, Path: "/me/bookings",
		Summary: "List my bookings", Tags: []string{"Bookings"},
		Security: bearerSecurity(),
	}, handler.myBookings)
	huma.Register(api, huma.Operation{
		OperationID: "listMyJobs", Method: http.MethodGet, Path: "/me/jobs",
		Summary: "List my assigned jobs", Tags: []string{"Bookings"},
		Security: bearerSecurity(), Metadata: roleMetadata(identity.RoleTechnician),
	}, handler.myJobs)
	huma.Register(api, huma.Operation{
		OperationID: "getJobByLink", Method: http.MethodGet, Path: "/jobs/link",
		Summary: "Read the job this SMS link is for", Tags: []string{"Bookings"},
		Security: bearerSecurity(),
		// The ONLY self-scoped job-link operation: it takes no booking id because the link itself
		// names the job. Deliberately separate from getBooking so that endpoint's ownership rule
		// stays free of any job-token special case.
		Metadata: jobLinkMetadata(jobScopeSelf),
	}, handler.jobByLink)
	huma.Register(api, huma.Operation{
		OperationID: "reviewBooking", Method: http.MethodPost, Path: "/bookings/{id}/review",
		Summary: "Review a completed booking", Tags: []string{"Bookings"}, DefaultStatus: http.StatusCreated,
		Security: bearerSecurity(), Metadata: roleMetadata(identity.RoleCustomer),
	}, handler.review)
}

// --- shared DTOs ------------------------------------------------------------

// bookingTechnician is who is coming — the customer's trust card.
//
// rating_count is served beside rating on purpose: technicians.rating defaults to 5.00, so a
// client that renders the rating alone shows a perfect score nobody earned. Zero means "no
// ratings yet", which the client renders as "New".
type bookingTechnician struct {
	EmployeeID  string  `json:"employee_id"`
	Name        string  `json:"name"`
	PhotoURL    string  `json:"photo_url"`
	Rating      float64 `json:"rating"`
	RatingCount int32   `json:"rating_count"`
}

type bookingResponse struct {
	AllowedActions   []string   `json:"allowed_actions,omitempty"`
	Address          string     `json:"address,omitempty" doc:"One line, as the customer entered it."`
	BookingID        uuid.UUID  `json:"booking_id"`
	CancellableUntil *time.Time `json:"cancellable_until,omitempty" doc:"Deadline for cancelling this booking yourself. Render the countdown from this, not from a client-side timer. Absent means no deadline applies. Once it passes AND a technician is assigned, CANCEL leaves allowed_actions."`
	CreatedAt        time.Time  `json:"created_at"`
	// CustomerName/CustomerPhone are the customer's own contact details, present for every caller
	// this endpoint ever answers — DetailFor only serves a party to the booking (the customer, the
	// assigned technician, or an admin), so this never widens who can read someone else's contact
	// details. The assigned technician needs the phone to reach the customer at the door, the same
	// reason /me/jobs and /jobs/link already carry it (JobResponse.CustomerPhone).
	CustomerName string `json:"customer_name,omitempty" doc:"The customer's name."`
	// CustomerPhone is absent once the customer has deleted their account — a scrubbed customer has
	// no dialable number, and rendering the anonymisation's bookkeeping token as if it were one
	// would be actively misleading rather than merely missing.
	CustomerPhone    string    `json:"customer_phone,omitempty" doc:"The customer's phone, E.164. Absent if the customer has deleted their account."`
	OrderID          uuid.UUID `json:"order_id,omitempty"`
	PaymentReference string    `json:"payment_reference,omitempty" doc:"Present only once a collection exists, which is after completion."`
	PaymentStatus    string    `json:"payment_status,omitempty"`
	QuotedTotalPaise int64     `json:"quoted_total_paise"`
	// ListTotalPaise is the PRE-discount price — equal to QuotedTotalPaise for a customer with no
	// subscription. Always present (never omitted) so the client can compare the two itself rather
	// than infer a discount from a field's absence: render the strikethrough only when they differ.
	// See docs/superpowers/specs/2026-08-01-quiet-subscription-design.md.
	ListTotalPaise int64              `json:"list_total_paise"`
	ScheduledFor   *time.Time         `json:"scheduled_for,omitempty"`
	ServiceName    string             `json:"service_name,omitempty"`
	State          string             `json:"state"`
	StateSince     *time.Time         `json:"state_since,omitempty" doc:"When the booking last entered this state — the client stamps each stage from it rather than keeping its own clock."`
	Technician     *bookingTechnician `json:"technician,omitempty" doc:"Absent until dispatch assigns one."`
	Version        int32              `json:"version" doc:"Echo it back on a transition to get optimistic-concurrency protection."`
}

type bookingOutput struct {
	Body bookingResponse
}

// --- POST /bookings ---------------------------------------------------------

// createRequest has no customer_id — the customer is the authenticated caller, taken from the
// token. Letting a client name the customer would let one customer book for another.
type createRequest struct {
	AddressID uuid.UUID `json:"address_id"`
	VariantID uuid.UUID `json:"variant_id"`
	Quantity  int32     `json:"quantity"`
}

type createBookingInput struct {
	// IdempotencyKey lets a client safely retry (or double-tap) create without making two bookings:
	// the same key returns the first result. Optional.
	IdempotencyKey string `header:"Idempotency-Key"`
	Body           createRequest
}

func (handler *Handler) create(ctx context.Context, input *createBookingInput) (*bookingOutput, error) {
	caller, ok := userFromContext(ctx)
	if !ok {
		return nil, toHumaError(handler.log, &badRequestError{msg: "authentication required"})
	}

	// Idempotency: dedupe retries and double-taps. The key is scoped to the caller, so one user's
	// key can never return another's booking.
	//
	// TWO LAYERS, ON PURPOSE. Postgres is the DURABLE record and the one that matters: it makes a
	// replayed key return the original booking whether or not Redis exists. Redis, when present,
	// only serialises SIMULTANEOUS requests — the store is lookup-then-insert with no unique
	// guard, so two truly concurrent taps can still both execute.
	//
	// It used to be Redis alone, which meant that with Redis unconfigured — a supported mode,
	// flow.Disabled() — idempotency silently did nothing, and one double-tapped Book button
	// created two bookings and dispatched two technicians to the same address.
	var keyID uuid.UUID
	haveKey := input.IdempotencyKey != ""
	if haveKey {
		keyID = audit.ActionKeyID("createBooking", caller.ID.String(), input.IdempotencyKey)

		if handler.flow != nil {
			release, _, lockErr := handler.flow.LockWait(ctx,
				"booking:"+caller.ID.String()+":"+input.IdempotencyKey, 10*time.Second, 3*time.Second)
			if lockErr != nil {
				return nil, toHumaError(handler.log, lockErr)
			}
			defer release()
		}

		stored, found, replayErr := handler.audit.ReplayCustomerAction(ctx, keyID)
		if replayErr != nil {
			return nil, toHumaError(handler.log, replayErr)
		}
		if found {
			var resp bookingResponse
			if err := audit.UnmarshalReceipt(stored, &resp); err != nil {
				// The row exists but cannot be decoded. Refuse rather than fall through and
				// create a second booking, which is the one outcome the header exists to prevent.
				return nil, toHumaError(handler.log, err)
			}
			return &bookingOutput{Body: resp}, nil
		}
	}

	created, err := handler.bookings.Create(ctx, booking.CreateInput{
		CustomerID: caller.ID, // the booker is the authenticated caller, never a body field
		AddressID:  input.Body.AddressID,
		VariantID:  input.Body.VariantID,
		Quantity:   input.Body.Quantity,
	})
	if err != nil {
		return nil, toHumaError(handler.log, err)
	}
	resp := bookingResponse{
		BookingID:        created.BookingID,
		OrderID:          created.OrderID,
		State:            created.State.String(),
		QuotedTotalPaise: created.QuotedTotal.Paise(),
		ListTotalPaise:   created.ListTotal.Paise(),
		AllowedActions:   actionStrings(booking.AllowedActions(created.State)),
	}
	// Recorded AFTER the booking is committed, and logged rather than returned on failure: the
	// booking exists and the customer must be told so. A failure here costs deduplication of a
	// later retry, which is strictly better than reporting an error for work that succeeded.
	if haveKey {
		if err := handler.audit.RecordCustomerAction(ctx, caller.ID, "createBooking", keyID, resp); err != nil {
			handler.log.Error("recording booking idempotency receipt", "err", err, "booking_id", created.BookingID)
		}
	}
	return &bookingOutput{Body: resp}, nil
}

// --- GET /bookings/{id} -----------------------------------------------------

func (handler *Handler) get(ctx context.Context, input *bookingIDInput) (*bookingOutput, error) {
	id, err := parseUUID(input.ID, "id")
	if err != nil {
		return nil, toHumaError(handler.log, err)
	}
	// The route declares no role metadata, so anyone with a valid session reaches this handler.
	// GetFor is what stops them reading a booking that is not theirs.
	caller, ok := userFromContext(ctx)
	if !ok {
		return nil, huma.Error401Unauthorized("unauthorized")
	}
	detail, err := handler.bookings.DetailFor(ctx, id, caller.ID, caller.Role)
	if err != nil {
		return nil, toHumaError(handler.log, err)
	}
	return &bookingOutput{Body: bookingDetailDTO(detail)}, nil
}

// bookingDetailDTO projects the domain read model onto the wire shape. Every field is copied
// explicitly so a change on either side is a compile error here rather than a silently missing
// value on the customer's tracking screen.
func bookingDetailDTO(detail booking.Detail) bookingResponse {
	resp := bookingResponse{
		AllowedActions:   actionStrings(detail.AllowedActions),
		Address:          detail.Address,
		BookingID:        detail.ID,
		CancellableUntil: detail.CancellableUntil,
		CreatedAt:        detail.CreatedAt,
		CustomerName:     detail.CustomerName,
		CustomerPhone:    detail.CustomerPhone,
		OrderID:          detail.OrderID,
		PaymentReference: detail.PaymentReference,
		PaymentStatus:    detail.PaymentStatus,
		QuotedTotalPaise: detail.QuotedTotal.Paise(),
		ListTotalPaise:   detail.ListTotal.Paise(),
		ScheduledFor:     detail.ScheduledFor,
		ServiceName:      detail.ServiceName,
		State:            detail.State.String(),
		StateSince:       detail.StateSince,
		Version:          detail.Version,
	}
	if detail.Technician != nil {
		resp.Technician = &bookingTechnician{
			EmployeeID:  detail.Technician.EmployeeID,
			Name:        detail.Technician.Name,
			PhotoURL:    detail.Technician.PhotoURL,
			Rating:      detail.Technician.Rating,
			RatingCount: detail.Technician.RatingCount,
		}
	}
	return resp
}

// --- POST /bookings/{id}/transitions ---------------------------------------

type transitionRequest struct {
	Action     string     `json:"action"`
	Technician *uuid.UUID `json:"technician_id,omitempty"`
	// Code is the dual-OTP code, required for VERIFY_START and VERIFY_COMPLETION — unless the
	// caller is the customer, who attests from their own session instead.
	Code string `json:"code,omitempty"`
	// PaymentMethod (UPI/CASH/ONLINE) is required for VERIFY_COMPLETION — how the customer paid.
	PaymentMethod string `json:"payment_method,omitempty"`
	// Version is the booking version the caller read. Send it and a concurrent change makes this
	// transition fail rather than silently overwrite; omit it and the transition applies to
	// whatever the booking is now.
	//
	// Deliberately OPTIONAL. Making it mandatory would break every existing caller, and this
	// endpoint is reached by the customer app, the technician's job link and ops alike. That
	// means the protection is opt-in and only as strong as the client — a weaker guarantee than
	// the mandatory echo the admin rescue flows enforce, and a knowing trade.
	Version *int32 `json:"version,omitempty"`
}

type transitionBookingInput struct {
	ID   string `path:"id" format:"uuid" doc:"Booking id"`
	Body transitionRequest
}

func (handler *Handler) transition(ctx context.Context, input *transitionBookingInput) (*bookingOutput, error) {
	id, err := parseUUID(input.ID, "id")
	if err != nil {
		return nil, toHumaError(handler.log, err)
	}
	action := booking.Action(input.Body.Action)
	if !action.Valid() {
		return nil, toHumaError(handler.log, &badRequestError{msg: "unknown action: " + input.Body.Action})
	}

	// The actor is the authenticated caller — attributed to the booking_events row, and
	// forgery-proof, because it comes from the verified token, not a header.
	caller, ok := userFromContext(ctx)
	if !ok {
		return nil, toHumaError(handler.log, &badRequestError{msg: "authentication required"})
	}
	actor := caller.ID

	transitionInput := booking.TransitionInput{
		Actor:            &actor,
		ActorRole:        caller.Role,
		AssignTechnician: input.Body.Technician,
	}
	if input.Body.Version != nil {
		expected := int64(*input.Body.Version)
		transitionInput.ExpectedVersion = &expected
	}
	// VERIFY_START / VERIFY_COMPLETION gate on the dual OTP. Build the guard so the code check
	// and the state change happen in one transaction.
	// The OTP is how a TECHNICIAN proves the customer consented. A customer acting from their own
	// authenticated session has already proved it — demanding they also type the code they were
	// told to read aloud would be asking them to authenticate to themselves, and it is exactly
	// what makes in-app attestation impossible. Ownership is still enforced downstream in
	// `Apply`, and the state machine still requires the technician to have moved the job to the
	// door first, so both parties must act either way.
	if purpose, needsOTP := otpPurposeFor(action); needsOTP && caller.Role != identity.RoleCustomer {
		if input.Body.Code == "" {
			return nil, toHumaError(handler.log, &badRequestError{msg: "code is required for " + input.Body.Action})
		}
		transitionInput.Guard = handler.verification.Guard(id, purpose, input.Body.Code)
	}

	// Completion also captures how the customer paid — it rides the booking.completed event to
	// the ledger.
	if action == booking.ActionVerifyCompletion {
		if !ledger.PaymentMethod(input.Body.PaymentMethod).Valid() {
			return nil, toHumaError(handler.log, &badRequestError{msg: "payment_method must be UPI, CASH, or ONLINE"})
		}
		transitionInput.PaymentMethod = input.Body.PaymentMethod
	}

	newState, err := handler.bookings.Apply(ctx, id, action, transitionInput)
	if err != nil {
		return nil, toHumaError(handler.log, err)
	}
	// AllowedActions here is the raw legal-from-state list, NOT the role-filtered one getBooking
	// serves — this response says "the booking moved", and the live screen re-reads for the
	// authoritative view. That is safe for the cancel window only because no customer-performable
	// transition lands in a state where CANCEL is still legal: VERIFY_START leaves ARRIVED for
	// IN_PROGRESS and VERIFY_COMPLETION leaves AWAITING_COMPLETION for COMPLETED, neither of which
	// permits CANCEL, and a successful CANCEL ends in CANCELLED. If a future action breaks that,
	// this list must become role-aware too, or it will advertise a cancel button that 409s.
	return &bookingOutput{Body: bookingResponse{
		BookingID:      id,
		State:          newState.String(),
		AllowedActions: actionStrings(booking.AllowedActions(newState)),
	}}, nil
}

// otpPurposeFor maps the two OTP-gated actions to their challenge purpose. Exhaustive-linted,
// so a new action cannot ship without a decision about whether it needs an OTP.
func otpPurposeFor(action booking.Action) (verification.Purpose, bool) {
	switch action {
	case booking.ActionVerifyStart:
		return verification.PurposeStart, true
	case booking.ActionVerifyCompletion:
		return verification.PurposeCompletion, true
	case booking.ActionConfirm, booking.ActionSearch, booking.ActionAssign, booking.ActionDepart,
		booking.ActionArrive, booking.ActionRequestCompletion, booking.ActionResume,
		booking.ActionEscalate, booking.ActionReschedule, booking.ActionCancel, booking.ActionFail:
		return "", false
	}
	return "", false
}

// --- GET /me/bookings -------------------------------------------------------

type summaryResponse struct {
	BookingID    string     `json:"booking_id"`
	State        string     `json:"state"`
	ServiceName  string     `json:"service_name"`
	City         string     `json:"city"`
	ScheduledFor *time.Time `json:"scheduled_for,omitempty"`
	QuotedTotal  string     `json:"quoted_total" doc:"Decimal rupees, e.g. \"599.00\" — NOT paise and NOT pre-formatted. Add the currency symbol client-side."`
	CreatedAt    time.Time  `json:"created_at"`
	// Both present so a history LIST can say who is coming and whether a booking is paid without
	// fetching the detail and the payment for every row.
	TechnicianName string `json:"technician_name,omitempty" doc:"Absent until dispatch assigns someone, and again if the job is reassigned."`
	PaymentStatus  string `json:"payment_status,omitempty" doc:"Absent until a collection exists, which is after completion."`
}

type myBookingsOutput struct {
	Body struct {
		Bookings []summaryResponse `json:"bookings"`
	}
}

func (handler *Handler) myBookings(ctx context.Context, _ *struct{}) (*myBookingsOutput, error) {
	caller, ok := userFromContext(ctx)
	if !ok {
		return nil, toHumaError(handler.log, &badRequestError{msg: "authentication required"})
	}
	summaries, err := handler.bookings.ListForCustomer(ctx, caller.ID)
	if err != nil {
		return nil, toHumaError(handler.log, err)
	}
	out := &myBookingsOutput{}
	out.Body.Bookings = make([]summaryResponse, len(summaries))
	for index, summary := range summaries {
		out.Body.Bookings[index] = summaryResponse{
			BookingID:      summary.BookingID.String(),
			State:          summary.State.String(),
			ServiceName:    summary.ServiceName,
			City:           summary.City,
			ScheduledFor:   summary.ScheduledFor,
			QuotedTotal:    summary.QuotedTotal.Rupees(),
			CreatedAt:      summary.CreatedAt,
			TechnicianName: summary.TechnicianName,
			PaymentStatus:  summary.PaymentStatus,
		}
	}
	return out, nil
}

// --- GET /me/jobs -----------------------------------------------------------

type jobResponse struct {
	BookingID      string     `json:"booking_id"`
	State          string     `json:"state"`
	AllowedActions []string   `json:"allowed_actions"`
	CustomerName   string     `json:"customer_name"`
	CustomerPhone  string     `json:"customer_phone"`
	ServiceName    string     `json:"service_name"`
	Line1          string     `json:"line1"`
	City           string     `json:"city"`
	Pincode        string     `json:"pincode"`
	Lat            float64    `json:"lat"`
	Lng            float64    `json:"lng"`
	ScheduledFor   *time.Time `json:"scheduled_for,omitempty"`
	QuotedTotal    string     `json:"quoted_total"`
}

type myJobsOutput struct {
	Body struct {
		Jobs []jobResponse `json:"jobs"`
	}
}

func (handler *Handler) myJobs(ctx context.Context, _ *struct{}) (*myJobsOutput, error) {
	caller, ok := userFromContext(ctx)
	if !ok {
		return nil, toHumaError(handler.log, &badRequestError{msg: "authentication required"})
	}
	jobs, err := handler.bookings.ListForTechnician(ctx, caller.ID)
	if err != nil {
		return nil, toHumaError(handler.log, err)
	}
	out := &myJobsOutput{}
	out.Body.Jobs = make([]jobResponse, len(jobs))
	for index, job := range jobs {
		out.Body.Jobs[index] = jobResponse{
			BookingID:      job.BookingID.String(),
			State:          job.State.String(),
			AllowedActions: actionStrings(job.AllowedActions),
			CustomerName:   job.CustomerName,
			CustomerPhone:  job.CustomerPhone,
			ServiceName:    job.ServiceName,
			Line1:          job.Line1,
			City:           job.City,
			Pincode:        job.Pincode,
			Lat:            job.Lat,
			Lng:            job.Lng,
			ScheduledFor:   job.ScheduledFor,
			QuotedTotal:    job.QuotedTotal.Rupees(),
		}
	}
	return out, nil
}

// --- POST /bookings/{id}/review --------------------------------------------

type reviewRequest struct {
	Rating  int32  `json:"rating"`
	Comment string `json:"comment"`
}

type reviewBookingInput struct {
	ID   string `path:"id" format:"uuid" doc:"Booking id"`
	Body reviewRequest
}

type statusOutput struct {
	Body struct {
		Status string `json:"status"`
	}
}

func (handler *Handler) review(ctx context.Context, input *reviewBookingInput) (*statusOutput, error) {
	id, err := parseUUID(input.ID, "id")
	if err != nil {
		return nil, toHumaError(handler.log, err)
	}
	caller, ok := userFromContext(ctx)
	if !ok {
		return nil, toHumaError(handler.log, &badRequestError{msg: "authentication required"})
	}
	if err := handler.reviews.Submit(ctx, id, caller.ID, input.Body.Rating, input.Body.Comment); err != nil {
		return nil, toHumaError(handler.log, err)
	}
	out := &statusOutput{}
	out.Body.Status = "recorded"
	return out, nil
}

// --- helpers ----------------------------------------------------------------

func parseUUID(raw, name string) (uuid.UUID, error) {
	id, err := uuid.Parse(raw)
	if err != nil {
		return uuid.Nil, &badRequestError{msg: "invalid " + name + ": must be a uuid"}
	}
	return id, nil
}

func actionStrings(actions []booking.Action) []string {
	names := make([]string, len(actions))
	for index, action := range actions {
		names[index] = action.String()
	}
	return names
}

// --- GET /jobs/link ---------------------------------------------------------

type jobLinkOutput struct {
	Body jobResponse
}

// jobByLink serves the one job a technician's SMS link speaks for.
//
// It returns the job whatever state it is in. A link to a finished job is not an error — the
// technician is scrolling yesterday's messages looking for today's work, and a wall of "expired"
// reads as a broken account. What they get instead is the job with an empty allowed_actions, which
// the page renders as a read-only summary.
func (handler *Handler) jobByLink(ctx context.Context, _ *struct{}) (*jobLinkOutput, error) {
	grant, ok := jobGrantFromContext(ctx)
	if !ok {
		// Only reachable with a job link. A session token authenticates fine but has no grant, so
		// it has no job to name here — /me/jobs is that caller's endpoint.
		return nil, huma.Error401Unauthorized("unauthorized")
	}

	job, err := handler.bookings.JobForTechnician(ctx, grant.BookingID, grant.TechnicianID)
	if err != nil {
		return nil, toHumaError(handler.log, err)
	}
	return &jobLinkOutput{Body: jobResponse{
		BookingID:      job.BookingID.String(),
		State:          job.State.String(),
		AllowedActions: actionStrings(job.AllowedActions),
		CustomerName:   job.CustomerName,
		CustomerPhone:  job.CustomerPhone,
		ServiceName:    job.ServiceName,
		Line1:          job.Line1,
		City:           job.City,
		Pincode:        job.Pincode,
		Lat:            job.Lat,
		Lng:            job.Lng,
		ScheduledFor:   job.ScheduledFor,
		QuotedTotal:    job.QuotedTotal.Rupees(),
	}}, nil
}
