package httpapi

// The quiet subscription's admin surface (docs/superpowers/specs/2026-08-01-quiet-subscription-
// design.md): grant a customer a plan, revoke one, and list the catalogue ops picks from. This
// is NOT a new top-level page — it rides the existing customer surface (admin_v11.go's
// customerDetail carries a Subscription card) exactly as the design says: "Ops gets grant and
// revoke in the admin console, and can see who holds what", on the record ops already opens for
// every other customer decision (block, lookup).
//
// internal/subscription owns the domain write (one storage.InTx, the acting admin from the
// token, the audit entry, the partial-unique-index translation). This file is THIN: decode,
// call one service method, map the error, return the DTO — the same shape as every other
// handler in this package.

import (
	"context"
	"errors"
	"net/http"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/google/uuid"

	"github.com/kokkondaBhanuteja/sethu-care/internal/identity"
	"github.com/kokkondaBhanuteja/sethu-care/internal/subscription"
)

func (handler *AdminHandler) registerAdminSubscription(api huma.API) {
	notFound := adminResponse{"404", "Not Found", adminError{}}
	stale := adminResponse{"409", "Conflict — the record moved since it was read", staleVersionError{}}
	alreadyActive := adminResponse{"409", "Conflict — this customer already holds an active plan", adminError{}}

	huma.Register(api, huma.Operation{
		OperationID: "opsListSubscriptionPlans", Method: http.MethodGet, Path: "/ops/subscription-plans",
		Summary: "The plan catalogue ops grants from", Tags: []string{"Ops Customers"},
		Security: bearerSecurity(), Metadata: roleMetadata(identity.RoleAdmin),
		Responses: adminResponses(api),
	}, handler.listSubscriptionPlans)

	huma.Register(api, huma.Operation{
		OperationID: "opsGrantSubscription", Method: http.MethodPost, Path: "/ops/customers/{id}/subscription/grant",
		Summary: "Grant a customer a subscription plan", Tags: []string{"Ops Customers"},
		Security: bearerSecurity(), Metadata: roleMetadata(identity.RoleAdmin),
		Responses: adminResponses(api, notFound, alreadyActive),
	}, handler.grantSubscription)

	huma.Register(api, huma.Operation{
		OperationID: "opsRevokeSubscription", Method: http.MethodPost, Path: "/ops/customers/{id}/subscription/revoke",
		Summary: "Revoke a customer's subscription plan", Tags: []string{"Ops Customers"},
		Security: bearerSecurity(), Metadata: roleMetadata(identity.RoleAdmin),
		Responses: adminResponses(api, notFound, stale),
	}, handler.revokeSubscription)
}

// --------------------------------------------------------------- shared DTO

// opsCustomerSubscription is the customer profile's subscription card. HasSubscription is true
// whenever a status=ACTIVE row exists AT ALL — including one that has lapsed past its IST-date
// expiry but was never explicitly revoked. IsCurrentlyActive additionally answers whether it is
// STILL discounting bookings right now (subscription.CustomerSubscription.ActiveAt): the partial
// unique index keys on status alone, so a lapsed-but-unrevoked row still blocks a NEW grant, and
// ops needs to see both facts to know whether a revoke is needed before granting again.
type opsCustomerSubscription struct {
	HasSubscription   bool       `json:"hasSubscription" required:"true"`
	IsCurrentlyActive bool       `json:"isCurrentlyActive" required:"true" doc:"False for a lapsed-by-date row that was never explicitly revoked — it still blocks a new grant."`
	PlanID            *string    `json:"planId,omitempty"`
	PlanName          *string    `json:"planName,omitempty"`
	DiscountBps       *int32     `json:"discountBps,omitempty" doc:"Basis points; 1000 = 10%. The SNAPSHOT taken at grant time, not the plan's current rate."`
	StartsAt          *time.Time `json:"startsAt,omitempty"`
	EndsAt            *time.Time `json:"endsAt,omitempty"`
	Note              *string    `json:"note,omitempty"`
	// Version is the CAS token Revoke must echo back — customer_subscriptions.version is a
	// BIGINT (not the int32 every other admin CAS uses), because it is a separate table with its
	// own concurrency story, not a retrofit onto provider/customer standing.
	Version *int64 `json:"version,omitempty"`
}

// subscriptionDTO maps the domain row onto the wire shape. nil means "never held one, or every
// grant was explicitly revoked" — the same well-defined-empty answer MySubscription gives the
// customer's own Account screen, just with the ops-only fields (note, version) restored.
func subscriptionDTO(current *subscription.CustomerSubscription) opsCustomerSubscription {
	if current == nil {
		return opsCustomerSubscription{}
	}
	planID := current.PlanID.String()
	planName := current.PlanName
	discountBps := current.DiscountBps
	startsAt := current.StartsAt
	endsAt := current.EndsAt
	note := current.Note
	version := current.Version
	return opsCustomerSubscription{
		HasSubscription:   true,
		IsCurrentlyActive: current.ActiveAt(time.Now()),
		PlanID:            &planID,
		PlanName:          &planName,
		DiscountBps:       &discountBps,
		StartsAt:          &startsAt,
		EndsAt:            &endsAt,
		Note:              &note,
		Version:           &version,
	}
}

// --------------------------------------------------------------- plan catalogue

// subscriptionPlanItem is one row of the catalogue the grant dialog picks from.
type subscriptionPlanItem struct {
	ID           string `json:"id" required:"true"`
	Name         string `json:"name" required:"true"`
	DiscountBps  int32  `json:"discountBps" required:"true" doc:"Basis points; 1000 = 10%."`
	DurationDays int32  `json:"durationDays" required:"true"`
}

type subscriptionPlansOutput struct {
	Body struct {
		Items []subscriptionPlanItem `json:"items" required:"true" nullable:"false"`
	}
}

// listSubscriptionPlans is the catalogue ops picks from when closing a deal — the design's
// deliberate small, curated set ("so nobody invents thirty-seven discount rates"), never free
// text per grant. A retired plan is absent here but keeps resolving for every existing grant.
func (handler *AdminHandler) listSubscriptionPlans(ctx context.Context, _ *struct{}) (*subscriptionPlansOutput, error) {
	plans, err := handler.subscriptions.ListPlans(ctx)
	if err != nil {
		return nil, toHumaError(handler.log, err)
	}
	out := &subscriptionPlansOutput{}
	out.Body.Items = make([]subscriptionPlanItem, 0, len(plans))
	for _, plan := range plans {
		out.Body.Items = append(out.Body.Items, subscriptionPlanItem{
			ID: plan.ID.String(), Name: plan.Name, DiscountBps: plan.DiscountBps, DurationDays: plan.DurationDays,
		})
	}
	return out, nil
}

// --------------------------------------------------------------- grant

type grantSubscriptionRequest struct {
	PlanID string `json:"planId" required:"true" doc:"A plan from GET /ops/subscription-plans."`
	// Note is optional context for the grant (e.g. "closing the Sunrise Hostel deal") — a grant
	// is additive and reversible by revoking, so unlike Revoke it does not require one.
	Note string `json:"note"`
}

type opsGrantSubscriptionInput struct {
	ID string `path:"id" doc:"Customer id"`
	AdminIdempotency
	Body grantSubscriptionRequest
}

type grantSubscriptionOutput struct {
	Body opsCustomerSubscription
}

// grantSubscription gives a customer a plan. The acting admin comes from the TOKEN
// (userFromContext), never the request body — an actor named in the body would make the audit
// trail forgeable, exactly the rule admin_booking_actions.go's logCallAttempt already enforces
// for a call attempt's author.
func (handler *AdminHandler) grantSubscription(ctx context.Context, in *opsGrantSubscriptionInput) (*grantSubscriptionOutput, error) {
	actor, ok := userFromContext(ctx)
	if !ok {
		return nil, huma.Error401Unauthorized("unauthorized")
	}
	customerID, err := uuid.Parse(in.ID)
	if err != nil {
		return nil, huma.Error404NotFound("customer not found")
	}
	planID, err := uuid.Parse(in.Body.PlanID)
	if err != nil {
		return nil, huma.Error400BadRequest("planId must be a uuid")
	}

	result, err := handler.subscriptions.Grant(ctx, subscription.GrantInput{
		CustomerID: customerID,
		PlanID:     planID,
		ActorID:    actor.ID,
		Note:       in.Body.Note,
	})
	if err != nil {
		return nil, handler.subscriptionWriteError(err)
	}
	return &grantSubscriptionOutput{Body: subscriptionDTO(&result)}, nil
}

// --------------------------------------------------------------- revoke

type revokeSubscriptionRequest struct {
	// Note is REQUIRED: revoking ends a negotiated commercial deal, so it must be a deliberate,
	// reasoned action recorded on the audit trail — never a stray click. Mirrors providerops'
	// Reject requiring a note on a rejection.
	Note string `json:"note" required:"true"`
	// Version is the CAS token the operator's console last read — the record could have moved
	// (or been revoked already) since then.
	Version int64 `json:"version" required:"true"`
}

type opsRevokeSubscriptionInput struct {
	ID string `path:"id" doc:"Customer id"`
	AdminIdempotency
	Body revokeSubscriptionRequest
}

type revokeSubscriptionOutput struct {
	Body opsCustomerSubscription
}

// revokeSubscription ends a customer's active plan. The acting admin comes from the token, same
// rule as grantSubscription. On success the customer's NEXT booking prices at list again — the
// discount resolver reads no ACTIVE row once this commits, exactly like a customer who never
// held one (internal/subscription's CLAUDE.md) — which is the end-to-end proof this actually
// works, not merely that a row flipped to REVOKED.
func (handler *AdminHandler) revokeSubscription(ctx context.Context, in *opsRevokeSubscriptionInput) (*revokeSubscriptionOutput, error) {
	actor, ok := userFromContext(ctx)
	if !ok {
		return nil, huma.Error401Unauthorized("unauthorized")
	}
	customerID, err := uuid.Parse(in.ID)
	if err != nil {
		return nil, huma.Error404NotFound("customer not found")
	}

	if err := handler.subscriptions.Revoke(ctx, subscription.RevokeInput{
		CustomerID:      customerID,
		ActorID:         actor.ID,
		Note:            in.Body.Note,
		ExpectedVersion: in.Body.Version,
	}); err != nil {
		return nil, handler.subscriptionWriteError(err)
	}

	// Revoke is error-only (it does not hand back a row); re-read so the response reflects the
	// post-revoke state (HasSubscription false) without a second round trip from the console.
	current, err := handler.subscriptions.AdminSubscriptionFor(ctx, customerID)
	if err != nil {
		return nil, toHumaError(handler.log, err)
	}
	return &revokeSubscriptionOutput{Body: subscriptionDTO(current)}, nil
}

// --------------------------------------------------------------- error mapping

// subscriptionVersionConflictBody is the 409 body for a stale version. Embedding the declared
// staleVersionError shape keeps the runtime JSON exactly what the contract documents — the same
// pattern as customerVersionConflictBody/providerVersionConflictBody, kept as its own type per
// family rather than shared, matching this package's existing convention.
type subscriptionVersionConflictBody struct {
	staleVersionError
}

func (conflict *subscriptionVersionConflictBody) Error() string  { return conflict.Message }
func (conflict *subscriptionVersionConflictBody) GetStatus() int { return http.StatusConflict }

// subscriptionWriteError maps a grant/revoke failure: the stale-version conflict gets its
// declared body, the domain's designed 404s/409/422 get theirs, and everything else flows
// through the one classify() mapping like every other handler.
func (handler *AdminHandler) subscriptionWriteError(err error) error {
	var stale *subscription.StaleVersionError
	if errors.As(err, &stale) {
		return &subscriptionVersionConflictBody{staleVersionError{
			Code: "VERSION_CONFLICT",
			// customer_subscriptions.version is a BIGINT; the console's shared conflict body is
			// int32 like every other admin CAS, and a subscription will never accumulate anywhere
			// near 2^31 revokes-and-regrants for one customer.
			CurrentVersion: int32(stale.CurrentVersion),
			Message:        "the record moved since it was read",
		}}
	}
	switch {
	case errors.Is(err, subscription.ErrCustomerNotFound):
		return huma.Error404NotFound("customer not found")
	case errors.Is(err, subscription.ErrPlanNotFound):
		return huma.Error404NotFound("plan not found")
	case errors.Is(err, subscription.ErrNoActiveSubscription):
		return huma.Error404NotFound("customer has no active subscription to revoke")
	case errors.Is(err, subscription.ErrAlreadyActive):
		// The failure mode the design calls out BY NAME: translate the partial unique index's
		// 23505 into a clean, actionable 409 rather than a 500.
		return huma.Error409Conflict(err.Error())
	case errors.Is(err, subscription.ErrRevokeNoteRequired):
		return huma.Error422UnprocessableEntity(err.Error())
	default:
		return toHumaError(handler.log, err)
	}
}
