package httpapi

import (
	"context"
	"errors"
	"net/http"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/google/uuid"

	"github.com/kokkondaBhanuteja/sethu-care/internal/customerops"
	"github.com/kokkondaBhanuteja/sethu-care/internal/identity"
	"github.com/kokkondaBhanuteja/sethu-care/internal/ops"
)

// The v1.1 surface: customers, support tickets and analytics.
//
// Customers and Analytics are LIVE — customers over internal/customerops, analytics over
// internal/ops. Tickets is still declared-only: no ticket table, service or intake flow exists
// anywhere in the system, so its three operations answer 501 rather than pretend. The console
// gates that section off the mock branch for exactly that reason.

func (handler *AdminHandler) registerAdminV11(api huma.API) {
	notFound := adminResponse{"404", "Not Found", adminError{}}
	stale := adminResponse{"409", "Conflict — the record moved since it was read", staleVersionError{}}

	huma.Register(api, huma.Operation{
		OperationID: "opsListCustomers", Method: http.MethodGet, Path: "/ops/customers",
		Summary: "List customers (v1.1)", Tags: []string{"Ops Customers"},
		Security: bearerSecurity(), Metadata: roleMetadata(identity.RoleAdmin),
		Responses: adminResponses(api),
	}, handler.listCustomers)

	huma.Register(api, huma.Operation{
		OperationID: "opsGetCustomer", Method: http.MethodGet, Path: "/ops/customers/{id}",
		Summary: "Customer detail (v1.1)", Tags: []string{"Ops Customers"},
		Security: bearerSecurity(), Metadata: roleMetadata(identity.RoleAdmin),
		Responses: adminResponses(api, notFound),
	}, handler.getCustomer)

	huma.Register(api, huma.Operation{
		OperationID: "opsBlockCustomer", Method: http.MethodPost, Path: "/ops/customers/{id}/block",
		Summary: "Block a customer (v1.1)", Tags: []string{"Ops Customers"},
		Security: bearerSecurity(), Metadata: roleMetadata(identity.RoleAdmin),
		Responses: adminResponses(api, notFound, stale),
	}, handler.blockCustomer)

	huma.Register(api, huma.Operation{
		OperationID: "opsListTickets", Method: http.MethodGet, Path: "/ops/tickets",
		Summary: "List support tickets (v1.1)", Tags: []string{"Ops Tickets"},
		Security: bearerSecurity(), Metadata: roleMetadata(identity.RoleAdmin),
		Responses: adminResponses(api),
	}, handler.listTickets)

	huma.Register(api, huma.Operation{
		OperationID: "opsGetTicket", Method: http.MethodGet, Path: "/ops/tickets/{id}",
		Summary: "Ticket detail with its message thread (v1.1)", Tags: []string{"Ops Tickets"},
		Security: bearerSecurity(), Metadata: roleMetadata(identity.RoleAdmin),
		Responses: adminResponses(api, notFound),
	}, handler.getTicket)

	huma.Register(api, huma.Operation{
		OperationID: "opsReplyToTicket", Method: http.MethodPost, Path: "/ops/tickets/{id}/reply",
		Summary: "Reply to a ticket (v1.1)", Tags: []string{"Ops Tickets"},
		Security: bearerSecurity(), Metadata: roleMetadata(identity.RoleAdmin),
		DefaultStatus: http.StatusCreated,
		Responses:     adminResponses(api, notFound, stale),
	}, handler.replyToTicket)

	huma.Register(api, huma.Operation{
		OperationID: "opsAnalyticsSummary", Method: http.MethodGet, Path: "/ops/analytics/summary",
		Summary: "Analytics headline metrics (v1.1)", Tags: []string{"Ops Analytics"},
		Security: bearerSecurity(), Metadata: roleMetadata(identity.RoleAdmin),
		Responses: adminResponses(api),
	}, handler.analyticsSummary)
}

// --------------------------------------------------------------- customers

type customerStatus string

const (
	customerStatusActive  customerStatus = "active"
	customerStatusBlocked customerStatus = "blocked"
)

// Schema names the customer-status vocabulary in the generated document.
func (customerStatus) Schema(registry huma.Registry) *huma.Schema {
	return adminEnumSchema(registry, "CustomerStatus", "",
		string(customerStatusActive), string(customerStatusBlocked))
}

type customerBlockReasonCode string

const (
	customerBlockReasonCodeAbusiveBehaviour      customerBlockReasonCode = "abusive_behaviour"
	customerBlockReasonCodeFraudSuspected        customerBlockReasonCode = "fraud_suspected"
	customerBlockReasonCodePaymentDefault        customerBlockReasonCode = "payment_default"
	customerBlockReasonCodeRepeatedCancellations customerBlockReasonCode = "repeated_cancellations"
	customerBlockReasonCodeSafetyIncident        customerBlockReasonCode = "safety_incident"
	customerBlockReasonCodeOther                 customerBlockReasonCode = "other"
)

// Schema names the customer-block vocabulary in the generated document.
func (customerBlockReasonCode) Schema(registry huma.Registry) *huma.Schema {
	return adminEnumSchema(registry, "CustomerBlockReasonCode", "",
		string(customerBlockReasonCodeAbusiveBehaviour), string(customerBlockReasonCodeFraudSuspected),
		string(customerBlockReasonCodePaymentDefault), string(customerBlockReasonCodeRepeatedCancellations),
		string(customerBlockReasonCodeSafetyIncident), string(customerBlockReasonCodeOther))
}

// customerFlag is a standing fact that should change how a support conversation goes. Flags are
// DERIVED on every read (internal/customerops), never stored — a stored flag goes stale the moment
// the customer's next booking lands.
type customerFlag string

const (
	customerFlagBlocked          customerFlag = "blocked"
	customerFlagVip              customerFlag = "vip"
	customerFlagHighCancellation customerFlag = "high_cancellation"
	customerFlagRepeatedRefunds  customerFlag = "repeated_refunds"
)

// Schema names the customer-flag vocabulary in the generated document.
func (customerFlag) Schema(registry huma.Registry) *huma.Schema {
	return adminEnumSchema(registry, "CustomerFlag", "",
		string(customerFlagBlocked), string(customerFlagVip),
		string(customerFlagHighCancellation), string(customerFlagRepeatedRefunds))
}

// CustomerListItem is one row of the customer list.
type CustomerListItem struct {
	Bookings           int32          `json:"bookings" required:"true"`
	Flags              []customerFlag `json:"flags" required:"true" nullable:"false"`
	ID                 string         `json:"id" required:"true"`
	JoinedAt           time.Time      `json:"joinedAt" required:"true"`
	LastBookingAt      *time.Time     `json:"lastBookingAt,omitempty"`
	LifetimeValuePaise int64          `json:"lifetimeValuePaise" required:"true"`
	Name               string         `json:"name" required:"true"`
	Phone              string         `json:"phone" required:"true" doc:"MASKED at the source — the list is never allowed to carry a full number."`
	Status             customerStatus `json:"status" required:"true"`
}

// customerStats is the lifetime block on the profile.
type customerStats struct {
	AvgRatingGiven     float64 `json:"avgRatingGiven" required:"true" doc:"0–5. The mean rating this customer GAVE providers, not one they received."`
	CancellationRate   float64 `json:"cancellationRate" required:"true" doc:"0–1, computed server-side so the console never divides."`
	CancelledBookings  int32   `json:"cancelledBookings" required:"true"`
	CompletedBookings  int32   `json:"completedBookings" required:"true"`
	LifetimeValuePaise int64   `json:"lifetimeValuePaise" required:"true"`
	RefundsPaise       int64   `json:"refundsPaise" required:"true"`
	TotalBookings      int32   `json:"totalBookings" required:"true"`
}

// customerAddress is one saved address on the profile.
type customerAddress struct {
	Area  string `json:"area" required:"true"`
	ID    string `json:"id" required:"true"`
	Label string `json:"label" required:"true"`
	Line  string `json:"line" required:"true"`
}

// customerBookingItem is one row of the profile's booking history — enough to scan and open, not
// the whole booking. Deliberately narrower than `bookingListItem`: the profile already knows whose
// bookings these are, so repeating the customer's own name and phone on every row would be both
// redundant and a second place for a full phone number to leak.
type customerBookingItem struct {
	AmountPaise int64        `json:"amountPaise" required:"true"`
	ID          string       `json:"id" required:"true"`
	Reference   string       `json:"reference" required:"true" doc:"The operator-facing reference, e.g. #B-8823."`
	ServiceName string       `json:"serviceName" required:"true"`
	SlotAt      *time.Time   `json:"slotAt,omitempty"`
	State       bookingState `json:"state" required:"true"`
}

// customerDetail is the §6.24 profile. Unlike the list it carries the REAL phone number: the
// operator has deliberately opened one record, and the header reveals the number on a further
// deliberate tap.
type customerDetail struct {
	Address           string                   `json:"address" required:"true"`
	Addresses         []customerAddress        `json:"addresses" required:"true" nullable:"false"`
	BlockedReasonCode *customerBlockReasonCode `json:"blockedReasonCode,omitempty"`
	Flags             []customerFlag           `json:"flags" required:"true" nullable:"false"`
	ID                string                   `json:"id" required:"true"`
	JoinedAt          time.Time                `json:"joinedAt" required:"true"`
	LastBookingAt     *time.Time               `json:"lastBookingAt,omitempty"`
	Name              string                   `json:"name" required:"true"`
	Phone             string                   `json:"phone" required:"true" doc:"The FULL number — the profile is the one place it is served."`
	RecentBookings    []customerBookingItem    `json:"recentBookings" required:"true" nullable:"false"`
	Stats             customerStats            `json:"stats" required:"true"`
	Status            customerStatus           `json:"status" required:"true"`
	Version           int32                    `json:"version" required:"true"`
	// Subscription is the quiet subscription's card (docs/superpowers/specs/2026-08-01-quiet-
	// subscription-design.md) — granted by ops, never bought in the app. Lives on this existing
	// profile rather than a new top-level page: it is one more fact about this customer, read and
	// acted on from the record ops already opens for every other decision.
	Subscription opsCustomerSubscription `json:"subscription" required:"true"`
}

type customersPage struct {
	Items      []CustomerListItem `json:"items" required:"true" nullable:"false"`
	NextCursor *string            `json:"nextCursor"`
	Total      int32              `json:"total" required:"true"`
}

type opsListCustomersInput struct {
	Query string `query:"q" doc:"Free-text search."`
	AdminPagination
}

type customersPageOutput struct {
	Body customersPage
}

func (handler *AdminHandler) listCustomers(ctx context.Context, in *opsListCustomersInput) (*customersPageOutput, error) {
	page, err := handler.customers.List(ctx, customerops.ListInput{
		Search: in.Query,
		Limit:  in.Limit,
		Cursor: in.Cursor,
	})
	if err != nil {
		return nil, toHumaError(handler.log, err)
	}

	body := customersPage{Items: make([]CustomerListItem, 0, len(page.Items)), Total: page.Total}
	for _, item := range page.Items {
		body.Items = append(body.Items, CustomerListItem{
			Bookings:           item.TotalBookings,
			Flags:              customerFlagsDTO(item.Flags),
			ID:                 item.ID.String(),
			JoinedAt:           item.JoinedAt,
			LastBookingAt:      item.LastBookingAt,
			LifetimeValuePaise: item.LifetimeValuePaise,
			Name:               item.Name,
			Phone:              item.MaskedPhone,
			Status:             customerStatusDTO(item.Status),
		})
	}
	if page.NextCursor != "" {
		nextCursor := page.NextCursor
		body.NextCursor = &nextCursor
	}
	return &customersPageOutput{Body: body}, nil
}

// customerStatusDTO maps the service's standing onto the contract's lowercase vocabulary.
func customerStatusDTO(standing customerops.Standing) customerStatus {
	if standing == customerops.StandingBlocked {
		return customerStatusBlocked
	}
	return customerStatusActive
}

// customerFlagsDTO carries the derived flags across. The service and the contract share one
// spelling, so this is a widening rather than a mapping — an unknown flag would fail the
// generated document's enum, which is the point.
func customerFlagsDTO(flags []customerops.Flag) []customerFlag {
	out := make([]customerFlag, 0, len(flags))
	for _, flag := range flags {
		out = append(out, customerFlag(flag))
	}
	return out
}

type opsCustomerPath struct {
	ID string `path:"id" doc:"Customer id"`
}

type customerDetailOutput struct {
	Body customerDetail
}

func (handler *AdminHandler) getCustomer(ctx context.Context, in *opsCustomerPath) (*customerDetailOutput, error) {
	customerID, err := uuid.Parse(in.ID)
	if err != nil {
		return nil, huma.Error404NotFound("customer not found")
	}

	profile, err := handler.customers.Get(ctx, customerID)
	if errors.Is(err, customerops.ErrCustomerNotFound) {
		return nil, huma.Error404NotFound("customer not found")
	}
	if err != nil {
		return nil, toHumaError(handler.log, err)
	}

	subscriptionRow, err := handler.subscriptions.AdminSubscriptionFor(ctx, customerID)
	if err != nil {
		return nil, toHumaError(handler.log, err)
	}

	body := customerDetail{
		Address:        profile.Address,
		Addresses:      make([]customerAddress, 0, len(profile.Addresses)),
		Flags:          customerFlagsDTO(profile.Flags),
		ID:             profile.ID.String(),
		JoinedAt:       profile.JoinedAt,
		LastBookingAt:  profile.LastBookingAt,
		Name:           profile.Name,
		Phone:          profile.Phone,
		RecentBookings: make([]customerBookingItem, 0, len(profile.RecentBookings)),
		Stats: customerStats{
			AvgRatingGiven:     profile.Stats.AvgRatingGiven,
			CancellationRate:   profile.Stats.CancellationRate,
			CancelledBookings:  profile.Stats.CancelledBookings,
			CompletedBookings:  profile.Stats.CompletedBookings,
			LifetimeValuePaise: profile.Stats.LifetimeValuePaise,
			RefundsPaise:       profile.Stats.RefundsPaise,
			TotalBookings:      profile.Stats.TotalBookings,
		},
		Status:       customerStatusDTO(profile.Status),
		Version:      profile.Version,
		Subscription: subscriptionDTO(subscriptionRow),
	}
	if profile.BlockedReasonCode != nil {
		reason := customerBlockReasonCode(*profile.BlockedReasonCode)
		body.BlockedReasonCode = &reason
	}
	for _, address := range profile.Addresses {
		body.Addresses = append(body.Addresses, customerAddress{
			Area:  address.Area,
			ID:    address.ID.String(),
			Label: address.Label,
			Line:  address.Line,
		})
	}
	for _, item := range profile.RecentBookings {
		body.RecentBookings = append(body.RecentBookings, customerBookingItem{
			AmountPaise: item.Amount.Paise(),
			ID:          item.ID.String(),
			// The console's one reference rule, shared with the bookings surface so the same
			// job reads the same way on every screen.
			Reference:   adminBookingReference(item.ID),
			ServiceName: item.ServiceName,
			SlotAt:      item.SlotAt,
			State:       bookingState(item.State),
		})
	}
	return &customerDetailOutput{Body: body}, nil
}

type blockCustomerRequest struct {
	Note       string                  `json:"note" required:"true"`
	ReasonCode customerBlockReasonCode `json:"reasonCode" required:"true"`
	Version    int32                   `json:"version" required:"true"`
}

type blockCustomerResult struct {
	CustomerID string         `json:"customerId" required:"true"`
	Status     customerStatus `json:"status" required:"true"`
	Version    int32          `json:"version" required:"true"`
}

type opsBlockCustomerInput struct {
	ID string `path:"id" doc:"Customer id"`
	AdminIdempotency
	Body blockCustomerRequest
}

type blockCustomerOutput struct {
	Body blockCustomerResult
}

func (handler *AdminHandler) blockCustomer(ctx context.Context, in *opsBlockCustomerInput) (*blockCustomerOutput, error) {
	actor, ok := userFromContext(ctx)
	if !ok {
		return nil, huma.Error401Unauthorized("unauthorized")
	}
	customerID, err := uuid.Parse(in.ID)
	if err != nil {
		return nil, huma.Error404NotFound("customer not found")
	}

	result, err := handler.customers.Block(ctx, customerops.BlockInput{
		CustomerID: customerID,
		// The acting admin comes from the token, never from the body — a request cannot name
		// someone else as the author of its own audit entry.
		ActorID:         actor.ID,
		Reason:          customerops.BlockReason(in.Body.ReasonCode),
		Note:            in.Body.Note,
		ExpectedVersion: in.Body.Version,
	})
	if err != nil {
		return nil, handler.customerWriteError(err)
	}

	return &blockCustomerOutput{Body: blockCustomerResult{
		CustomerID: customerID.String(),
		Status:     customerStatusDTO(result.Status),
		Version:    result.Version,
	}}, nil
}

// customerVersionConflictBody is the 409 body for a stale version. Embedding the declared
// staleVersionError shape keeps the runtime JSON exactly what the contract documents.
type customerVersionConflictBody struct {
	staleVersionError
}

func (conflict *customerVersionConflictBody) Error() string  { return conflict.Message }
func (conflict *customerVersionConflictBody) GetStatus() int { return http.StatusConflict }

// customerWriteError maps a customer mutation failure: the designed conflict gets its declared
// body, a missing customer is a clean 404, and everything else flows through the one classify()
// mapping like every other handler.
func (handler *AdminHandler) customerWriteError(err error) error {
	var stale *customerops.StaleVersionError
	if errors.As(err, &stale) {
		return &customerVersionConflictBody{staleVersionError{
			Code:           "VERSION_CONFLICT",
			CurrentVersion: stale.CurrentVersion,
			Message:        "the record moved since it was read",
		}}
	}
	if errors.Is(err, customerops.ErrCustomerNotFound) {
		return huma.Error404NotFound("customer not found")
	}
	return toHumaError(handler.log, err)
}

// ----------------------------------------------------------------- tickets

type ticketStatus string

const (
	ticketStatusOpen            ticketStatus = "open"
	ticketStatusPendingCustomer ticketStatus = "pending_customer"
	ticketStatusResolved        ticketStatus = "resolved"
	ticketStatusClosed          ticketStatus = "closed"
)

// Schema names the ticket-status vocabulary in the generated document.
func (ticketStatus) Schema(registry huma.Registry) *huma.Schema {
	return adminEnumSchema(registry, "TicketStatus", "",
		string(ticketStatusOpen), string(ticketStatusPendingCustomer),
		string(ticketStatusResolved), string(ticketStatusClosed))
}

type ticketPriority string

const (
	ticketPriorityLow    ticketPriority = "low"
	ticketPriorityNormal ticketPriority = "normal"
	ticketPriorityHigh   ticketPriority = "high"
	ticketPriorityUrgent ticketPriority = "urgent"
)

// Schema names the ticket-priority vocabulary in the generated document.
func (ticketPriority) Schema(registry huma.Registry) *huma.Schema {
	return adminEnumSchema(registry, "TicketPriority", "",
		string(ticketPriorityLow), string(ticketPriorityNormal),
		string(ticketPriorityHigh), string(ticketPriorityUrgent))
}

type ticketAuthorKind string

const (
	ticketAuthorKindCustomer ticketAuthorKind = "customer"
	ticketAuthorKindAdmin    ticketAuthorKind = "admin"
	ticketAuthorKindSystem   ticketAuthorKind = "system"
)

// Schema names the ticket-author vocabulary in the generated document.
func (ticketAuthorKind) Schema(registry huma.Registry) *huma.Schema {
	return adminEnumSchema(registry, "TicketAuthorKind", "",
		string(ticketAuthorKindCustomer), string(ticketAuthorKindAdmin), string(ticketAuthorKindSystem))
}

// TicketListItem is one row of the ticket list. Exported because ticketDetail embeds it.
type TicketListItem struct {
	BookingRef   *string        `json:"bookingRef"`
	CreatedAt    time.Time      `json:"createdAt" required:"true"`
	CustomerName string         `json:"customerName" required:"true"`
	ID           string         `json:"id" required:"true"`
	Priority     ticketPriority `json:"priority" required:"true"`
	Reference    string         `json:"reference" required:"true"`
	Status       ticketStatus   `json:"status" required:"true"`
	Subject      string         `json:"subject" required:"true"`
	UpdatedAt    time.Time      `json:"updatedAt" required:"true"`
}

type ticketMessage struct {
	At         time.Time        `json:"at" required:"true"`
	AuthorKind ticketAuthorKind `json:"authorKind" required:"true"`
	AuthorName string           `json:"authorName" required:"true"`
	Body       string           `json:"body" required:"true"`
	ID         string           `json:"id" required:"true"`
}

type ticketDetail struct {
	TicketListItem
	Messages []ticketMessage `json:"messages" required:"true" nullable:"false"`
	Version  int32           `json:"version" required:"true"`
}

type ticketsPage struct {
	Items      []TicketListItem `json:"items" required:"true" nullable:"false"`
	NextCursor *string          `json:"nextCursor"`
	Total      int32            `json:"total" required:"true"`
}

type opsListTicketsInput struct {
	Status ticketStatus `query:"status" doc:"Defaults to open."`
	AdminPagination
}

type ticketsPageOutput struct {
	Body ticketsPage
}

func (handler *AdminHandler) listTickets(_ context.Context, _ *opsListTicketsInput) (*ticketsPageOutput, error) {
	return nil, notImplemented("opsListTickets")
}

type opsTicketPath struct {
	ID string `path:"id" doc:"Ticket id"`
}

type ticketDetailOutput struct {
	Body ticketDetail
}

func (handler *AdminHandler) getTicket(_ context.Context, _ *opsTicketPath) (*ticketDetailOutput, error) {
	return nil, notImplemented("opsGetTicket")
}

type ticketReplyRequest struct {
	Body    string `json:"body" required:"true"`
	Version int32  `json:"version" required:"true"`
}

type opsReplyToTicketInput struct {
	ID string `path:"id" doc:"Ticket id"`
	AdminIdempotency
	Body ticketReplyRequest
}

type ticketMessageOutput struct {
	Body ticketMessage
}

func (handler *AdminHandler) replyToTicket(_ context.Context, _ *opsReplyToTicketInput) (*ticketMessageOutput, error) {
	return nil, notImplemented("opsReplyToTicket")
}

// --------------------------------------------------------------- analytics

// metricDelta is a metric's movement against the SAME window shifted back by its own length.
// `isGood` — not the sign — decides the colour the console paints, because up is not reliably
// good: a rising cancellation rate and a rising assignment time are both bad news (§6.5/§6.28).
// `value` is signed and carries the metric's own unit; the view formats it.
type metricDelta struct {
	IsGood bool    `json:"isGood" required:"true"`
	Value  float64 `json:"value" required:"true"`
}

// serviceVolume is one TOP SERVICES row.
type serviceVolume struct {
	Count   int32  `json:"count" required:"true"`
	Service string `json:"service" required:"true" doc:"Server content — rendered as-is, never localised."`
}

// cancellationReasonCount is one CANCELLATION REASONS row. The CODE crosses the wire, not prose:
// the console owns the wording, in three locales.
type cancellationReasonCount struct {
	Count      int32  `json:"count" required:"true"`
	ReasonCode string `json:"reasonCode" required:"true" doc:"The stored vocabulary, or 'unspecified' for a cancellation recorded outside the rescue flow."`
}

// zoneHealth is the dot beside a zone row — a platform judgement, so the server sets it.
type zoneHealth string

const (
	zoneHealthGood  zoneHealth = "good"
	zoneHealthWatch zoneHealth = "watch"
	zoneHealthRisk  zoneHealth = "risk"
)

// Schema names the zone-health vocabulary in the generated document.
func (zoneHealth) Schema(registry huma.Registry) *huma.Schema {
	return adminEnumSchema(registry, "ZoneHealth", "",
		string(zoneHealthGood), string(zoneHealthWatch), string(zoneHealthRisk))
}

// zonePerformance is one ZONE PERFORMANCE row.
type zonePerformance struct {
	CompletionRate float64    `json:"completionRate" required:"true" doc:"0–1, over TERMINAL bookings only."`
	Health         zoneHealth `json:"health" required:"true"`
	Jobs           int32      `json:"jobs" required:"true"`
	Zone           string     `json:"zone" required:"true" doc:"Server content — rendered as-is."`
}

// analyticsSummary is the §6.28 read model: a fixed metric set over one window, each figure paired
// with its movement, plus three breakdowns. Named fields rather than a generic metric list, because
// the screen draws a fixed set and a list would let a metric silently go missing.
type analyticsSummary struct {
	ActiveProviders          int32                     `json:"activeProviders" required:"true" doc:"Providers who actually worked in the window, not merely those who were online."`
	ActiveProvidersDelta     metricDelta               `json:"activeProvidersDelta" required:"true"`
	AdminVerifiedCompletions int32                     `json:"adminVerifiedCompletions" required:"true" doc:"The OTP-trust guard metric (§1.7): completions an admin asserted rather than the customer's OTP proving."`
	AdminVerifiedDelta       metricDelta               `json:"adminVerifiedDelta" required:"true"`
	AvgAckMs                 int64                     `json:"avgAckMs" required:"true" doc:"Mean time from a CRITICAL alert surfacing to acknowledgement, in ms."`
	AvgAckDelta              metricDelta               `json:"avgAckDelta" required:"true"`
	AvgAssignMs              int64                     `json:"avgAssignMs" required:"true" doc:"Mean SEARCHING → ASSIGNED, in ms — measures the automation."`
	AvgAssignDelta           metricDelta               `json:"avgAssignDelta" required:"true"`
	AvgRating                float64                   `json:"avgRating" required:"true" doc:"0–5."`
	AvgRatingDelta           metricDelta               `json:"avgRatingDelta" required:"true"`
	Bookings                 int32                     `json:"bookings" required:"true"`
	BookingsDelta            metricDelta               `json:"bookingsDelta" required:"true"`
	BookingsSparkline        []int32                   `json:"bookingsSparkline" required:"true" nullable:"false" doc:"Oldest → newest, eight points."`
	CancellationRate         float64                   `json:"cancellationRate" required:"true" doc:"0–1."`
	CancellationDelta        metricDelta               `json:"cancellationDelta" required:"true"`
	CancellationReasons      []cancellationReasonCount `json:"cancellationReasons" required:"true" nullable:"false"`
	CompletionRate           float64                   `json:"completionRate" required:"true" doc:"0–1."`
	CompletionDelta          metricDelta               `json:"completionDelta" required:"true"`
	Escalations              int32                     `json:"escalations" required:"true"`
	EscalationsDelta         metricDelta               `json:"escalationsDelta" required:"true"`
	Period                   string                    `json:"period" required:"true"`
	RevenuePaise             int64                     `json:"revenuePaise" required:"true"`
	RevenueDelta             metricDelta               `json:"revenueDelta" required:"true"`
	TopServices              []serviceVolume           `json:"topServices" required:"true" nullable:"false"`
	UpdatedAt                time.Time                 `json:"updatedAt" required:"true"`
	Zones                    []zonePerformance         `json:"zones" required:"true" nullable:"false"`
}

type opsAnalyticsSummaryInput struct {
	Period string `query:"period" doc:"One of today | week | month. Omitted takes today."`
}

type analyticsSummaryOutput struct {
	Body analyticsSummary
}

func (handler *AdminHandler) analyticsSummary(ctx context.Context, in *opsAnalyticsSummaryInput) (*analyticsSummaryOutput, error) {
	// Validated at the edge rather than left to the service's error: a console asking for a window
	// this endpoint does not serve must be told so, not quietly shown today's numbers under the
	// label it asked for.
	period := ops.AnalyticsPeriod(in.Period)
	switch period {
	case "", ops.AnalyticsToday, ops.AnalyticsWeek, ops.AnalyticsMonth:
	default:
		return nil, huma.Error400BadRequest("period must be one of today, week or month")
	}

	summary, err := handler.ops.AnalyticsSummaryFor(ctx, period)
	if err != nil {
		return nil, toHumaError(handler.log, err)
	}

	body := analyticsSummary{
		ActiveProviders:          summary.ActiveProviders,
		ActiveProvidersDelta:     countDelta(summary.ActiveProvidersDelta),
		AdminVerifiedCompletions: summary.AdminVerifiedCompletions,
		AdminVerifiedDelta:       countDelta(summary.AdminVerifiedDelta),
		AvgAckMs:                 summary.AvgAckMs,
		AvgAckDelta:              countDelta(summary.AvgAckDelta),
		AvgAssignMs:              summary.AvgAssignMs,
		AvgAssignDelta:           countDelta(summary.AvgAssignDelta),
		AvgRating:                summary.AvgRating,
		AvgRatingDelta:           rateDeltaDTO(summary.AvgRatingDelta),
		Bookings:                 summary.Bookings,
		BookingsDelta:            countDelta(summary.BookingsDelta),
		BookingsSparkline:        summary.BookingsSparkline,
		CancellationRate:         summary.CancellationRate,
		CancellationDelta:        rateDeltaDTO(summary.CancellationDelta),
		CancellationReasons:      make([]cancellationReasonCount, 0, len(summary.CancellationReasons)),
		CompletionRate:           summary.CompletionRate,
		CompletionDelta:          rateDeltaDTO(summary.CompletionDelta),
		Escalations:              summary.Escalations,
		EscalationsDelta:         countDelta(summary.EscalationsDelta),
		Period:                   string(summary.Period),
		RevenuePaise:             summary.RevenuePaise,
		RevenueDelta:             countDelta(summary.RevenueDelta),
		TopServices:              make([]serviceVolume, 0, len(summary.TopServices)),
		UpdatedAt:                summary.UpdatedAt,
		Zones:                    make([]zonePerformance, 0, len(summary.Zones)),
	}
	if body.Period == "" {
		body.Period = string(ops.AnalyticsToday)
	}
	if body.BookingsSparkline == nil {
		body.BookingsSparkline = []int32{}
	}
	for _, item := range summary.TopServices {
		body.TopServices = append(body.TopServices, serviceVolume{Count: item.Count, Service: item.Service})
	}
	for _, item := range summary.CancellationReasons {
		body.CancellationReasons = append(body.CancellationReasons,
			cancellationReasonCount{Count: item.Count, ReasonCode: item.ReasonCode})
	}
	for _, item := range summary.Zones {
		body.Zones = append(body.Zones, zonePerformance{
			CompletionRate: item.CompletionRate,
			Health:         zoneHealth(item.Health),
			Jobs:           item.Jobs,
			Zone:           item.Zone,
		})
	}
	return &analyticsSummaryOutput{Body: body}, nil
}

// countDelta widens the service's integer delta onto the one wire shape. Deltas travel as floats
// so a rate and a count can share a type; the console formats by the metric, not by the delta.
func countDelta(delta ops.MetricDelta) metricDelta {
	return metricDelta{IsGood: delta.IsGood, Value: float64(delta.Value)}
}

func rateDeltaDTO(delta ops.RateDelta) metricDelta {
	return metricDelta{IsGood: delta.IsGood, Value: delta.Value}
}
