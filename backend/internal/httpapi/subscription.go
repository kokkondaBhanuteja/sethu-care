package httpapi

import (
	"context"
	"log/slog"
	"net/http"
	"time"

	"github.com/danielgtaylor/huma/v2"

	"github.com/kokkondaBhanuteja/sethu-care/internal/identity"
	"github.com/kokkondaBhanuteja/sethu-care/internal/subscription"
)

// SubscriptionHandler serves a customer's own read of the quiet subscription
// (docs/superpowers/specs/2026-08-01-quiet-subscription-design.md) — the Account screen, and
// nothing else. There is deliberately no list-plans or browse-offers endpoint here: the design's
// whole point is that this is granted by ops, never shopped for, so the only thing a customer's
// own session can ever ask is "what do I currently hold".
type SubscriptionHandler struct {
	subscriptions *subscription.Service
	log           *slog.Logger
}

func NewSubscriptionHandler(subscriptions *subscription.Service, log *slog.Logger) *SubscriptionHandler {
	return &SubscriptionHandler{subscriptions: subscriptions, log: log}
}

func (handler *SubscriptionHandler) RegisterHuma(api huma.API) {
	huma.Register(api, huma.Operation{
		OperationID: "mySubscription", Method: http.MethodGet, Path: "/me/subscription",
		Summary: "My subscription, if any", Tags: []string{"Subscription"},
		Security: bearerSecurity(), Metadata: roleMetadata(identity.RoleCustomer),
	}, handler.mySubscription)
}

// mySubscriptionOutput is a WELL-DEFINED EMPTY RESPONSE for "no subscription" — HasSubscription
// false and every other field absent — never a 404. "I have no subscription" is a normal answer
// for this endpoint, exactly as an empty booking history is not a 404 on GET /me/bookings.
type mySubscriptionOutput struct {
	Body struct {
		HasSubscription bool `json:"has_subscription"`
		// PlanName/DiscountBps/ValidUntil are present only when HasSubscription is true. All three
		// are omitted together — never a partial membership.
		PlanName    string     `json:"plan_name,omitempty"`
		DiscountBps int32      `json:"discount_bps,omitempty" doc:"Basis points; 1000 = 10%."`
		ValidUntil  *time.Time `json:"valid_until,omitempty"`
	}
}

func (handler *SubscriptionHandler) mySubscription(ctx context.Context, _ *struct{}) (*mySubscriptionOutput, error) {
	caller, ok := userFromContext(ctx)
	if !ok {
		return nil, toHumaError(handler.log, &badRequestError{msg: "authentication required"})
	}
	membership, err := handler.subscriptions.MySubscription(ctx, caller.ID)
	if err != nil {
		return nil, toHumaError(handler.log, err)
	}
	out := &mySubscriptionOutput{}
	if membership == nil {
		// out.Body.HasSubscription stays false at its zero value; nothing else is set. This is the
		// success path, not an edge case — most customers reach it, and always will, by design.
		return out, nil
	}
	out.Body.HasSubscription = true
	out.Body.PlanName = membership.PlanName
	out.Body.DiscountBps = membership.DiscountBps
	validUntil := membership.EndsAt
	out.Body.ValidUntil = &validUntil
	return out, nil
}
