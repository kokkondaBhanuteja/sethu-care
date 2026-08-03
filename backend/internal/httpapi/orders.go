package httpapi

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"net/url"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/google/uuid"

	"github.com/kokkondaBhanuteja/sethu-care/internal/audit"
	"github.com/kokkondaBhanuteja/sethu-care/internal/auth"
	"github.com/kokkondaBhanuteja/sethu-care/internal/flow"
	"github.com/kokkondaBhanuteja/sethu-care/internal/identity"
	"github.com/kokkondaBhanuteja/sethu-care/internal/ledger"
	"github.com/kokkondaBhanuteja/sethu-care/internal/order"
	"github.com/kokkondaBhanuteja/sethu-care/internal/razorpay"
)

// OrderHandler serves slice C2 of the appliance store — cart, checkout, payment (see
// docs/superpowers/specs/2026-08-01-appliance-store-design.md). The cart itself is client-side
// (see apps/customer/src/features/cart's own CLAUDE.md for why); the first the backend ever
// hears of it is checkout, which creates the order and its items in one call. Claiming a serial,
// stamping warranty and auto-creating the delivery booking are C3 and do not live here.
//
// This mirrors PaymentHandler (payments.go) almost exactly — same lazy payment-link creation,
// same UPI fallback when Razorpay is not configured — for a purchase that has no booking to hang
// a collection off, so it carries its own ledger.ProductPayment reads instead of
// ledger.Collection's booking/technician-scoped ones.
type OrderHandler struct {
	orders   *order.Service
	ledger   *ledger.Service
	razorpay *razorpay.Client
	// audit backs the DURABLE half of checkout's Idempotency-Key dedupe — the same mechanism
	// bookings.go's createBooking uses (C2 review: checkout had shipped with none, so a retry or a
	// double-tap created a second PRODUCT order with its own payment link). Required, not
	// optional: without it a replayed key would check out twice.
	audit *audit.Service
	// flow only serialises simultaneous requests carrying one key. Optional — Redis may be absent.
	flow     *flow.Controller
	upiVPA   string
	upiPayee string
	log      *slog.Logger
}

func NewOrderHandler(orderService *order.Service, ledgerService *ledger.Service, razorpayClient *razorpay.Client, auditor *audit.Service, control *flow.Controller, upiVPA, upiPayee string, log *slog.Logger) *OrderHandler {
	return &OrderHandler{
		orders: orderService, ledger: ledgerService, razorpay: razorpayClient,
		audit: auditor, flow: control, upiVPA: upiVPA, upiPayee: upiPayee, log: log,
	}
}

func (handler *OrderHandler) RegisterHuma(api huma.API) {
	huma.Register(api, huma.Operation{
		OperationID: "checkout", Method: http.MethodPost, Path: "/orders/checkout",
		Summary: "Buy the cart's contents", Tags: []string{"Orders"}, DefaultStatus: http.StatusCreated,
		Security: bearerSecurity(), Metadata: roleMetadata(identity.RoleCustomer),
	}, handler.checkout)
	huma.Register(api, huma.Operation{
		OperationID: "getOrder", Method: http.MethodGet, Path: "/orders/{id}",
		Summary: "Get a product order and its payment status", Tags: []string{"Orders"},
		Security: bearerSecurity(),
	}, handler.get)
}

// ---- DTOs -------------------------------------------------------------------------------

type checkoutLineRequest struct {
	ProductID string `json:"product_id" format:"uuid"`
	Quantity  int32  `json:"quantity"`
}

type checkoutRequest struct {
	Lines []checkoutLineRequest `json:"lines"`
	// DeliveryAddressID is REQUIRED — see order.ErrAddressRequired's own doc for why checkout
	// refuses to place a product order without one, rather than leaving C3's fulfilment consumer
	// to guess at the customer's default saved address (the gap this field closes). Must name one
	// of the caller's OWN addresses; order.Service.Checkout verifies ownership before writing
	// anything (order.ErrAddressNotOwned).
	DeliveryAddressID string `json:"delivery_address_id" format:"uuid"`
}

type checkoutInput struct {
	// IdempotencyKey lets a client safely retry (or double-tap) checkout without buying twice: the
	// same key returns the first result. Optional, but mirrors createBooking's own header exactly
	// (bookings.go) — same two-layer defence, same reasoning: this is a purchase, not a read.
	IdempotencyKey string `header:"Idempotency-Key"`
	Body           checkoutRequest
}

type orderLineResponse struct {
	ProductModelID string `json:"product_model_id"`
	Quantity       int32  `json:"quantity"`
	UnitPricePaise int64  `json:"unit_price_paise"`
	LineTotalPaise int64  `json:"line_total_paise"`
}

// orderPaymentResponse mirrors paymentResponse (payments.go) minus the booking-only fields —
// PaymentLink is present only while Status is still PENDING, same rule as that DTO.
type orderPaymentResponse struct {
	Reference   string `json:"reference"`
	Amount      string `json:"amount"`
	Status      string `json:"status"`
	PaymentLink string `json:"payment_link,omitempty"`
}

type orderResponse struct {
	ID         string                `json:"id"`
	Status     string                `json:"status"`
	TotalPaise int64                 `json:"total_paise"`
	Lines      []orderLineResponse   `json:"lines"`
	Payment    *orderPaymentResponse `json:"payment,omitempty"`
}

func toOrderResponse(placed order.Order) orderResponse {
	lines := make([]orderLineResponse, len(placed.Lines))
	for index, line := range placed.Lines {
		lines[index] = orderLineResponse{
			ProductModelID: line.ProductModelID.String(), Quantity: line.Quantity,
			UnitPricePaise: line.UnitPrice.Paise(), LineTotalPaise: line.LineTotal.Paise(),
		}
	}
	return orderResponse{
		ID: placed.ID.String(), Status: placed.Status.String(),
		TotalPaise: placed.Total.Paise(), Lines: lines,
	}
}

// ---- checkout -----------------------------------------------------------------------------

type checkoutOutput struct {
	Body orderResponse
}

// checkout prices the cart, writes the order, and eagerly opens its payment link — unlike a
// booking's collection (created lazily on first GET /bookings/{id}/payment, once the job
// completes), a product order has nothing else to wait for, so checkout returns the link in the
// same response.
//
// IDEMPOTENCY mirrors createBooking (bookings.go) exactly — same two layers, same reasoning:
// Postgres (via internal/audit's customer replay store) is the DURABLE record, so a replayed key
// returns the original order whether or not Redis exists; the flow lock only serialises
// SIMULTANEOUS requests carrying the same key, which the lookup-then-insert replay store cannot
// do on its own. Without this, a network-level retry or a double-tapped Checkout button created a
// SECOND product order with its own payment link — order_items_order_model_idx and
// payments_order_id_unique_idx guarantee properties WITHIN one order, never "one order per cart".
func (handler *OrderHandler) checkout(ctx context.Context, input *checkoutInput) (*checkoutOutput, error) {
	caller, ok := userFromContext(ctx)
	if !ok {
		return nil, toHumaError(handler.log, &badRequestError{msg: "authentication required"})
	}
	if len(input.Body.Lines) == 0 {
		return nil, toHumaError(handler.log, order.ErrEmptyCart)
	}
	lines := make([]order.Line, len(input.Body.Lines))
	for index, line := range input.Body.Lines {
		productID, err := parseUUID(line.ProductID, "product_id")
		if err != nil {
			return nil, toHumaError(handler.log, err)
		}
		lines[index] = order.Line{ProductModelID: productID, Quantity: line.Quantity}
	}
	if input.Body.DeliveryAddressID == "" {
		return nil, toHumaError(handler.log, order.ErrAddressRequired)
	}
	deliveryAddressID, err := parseUUID(input.Body.DeliveryAddressID, "delivery_address_id")
	if err != nil {
		return nil, toHumaError(handler.log, err)
	}

	var keyID uuid.UUID
	haveKey := input.IdempotencyKey != ""
	if haveKey {
		keyID = audit.ActionKeyID("checkout", caller.ID.String(), input.IdempotencyKey)

		if handler.flow != nil {
			release, _, lockErr := handler.flow.LockWait(ctx,
				"checkout:"+caller.ID.String()+":"+input.IdempotencyKey, 10*time.Second, 3*time.Second)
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
			var resp orderResponse
			if err := audit.UnmarshalReceipt(stored, &resp); err != nil {
				// The row exists but cannot be decoded. Refuse rather than fall through and check
				// out a second time, which is the one outcome the header exists to prevent.
				return nil, toHumaError(handler.log, err)
			}
			return &checkoutOutput{Body: resp}, nil
		}
	}

	placed, err := handler.orders.Checkout(ctx, order.CheckoutInput{
		CustomerID: caller.ID, Lines: lines, DeliveryAddressID: deliveryAddressID,
	})
	if err != nil {
		return nil, toHumaError(handler.log, err)
	}

	payment, err := handler.ledger.OpenProductOrderPayment(ctx, placed.ID, placed.Total, caller.ID)
	if err != nil {
		return nil, toHumaError(handler.log, err)
	}

	response := toOrderResponse(placed)
	response.Payment = handler.paymentResponse(ctx, payment)

	// Recorded AFTER the order is committed, and logged rather than returned on failure: the order
	// exists and the customer must be told so. A failure here costs deduplication of a later
	// retry, which is strictly better than reporting an error for a purchase that succeeded.
	if haveKey {
		if err := handler.audit.RecordCustomerAction(ctx, caller.ID, "checkout", keyID, response); err != nil {
			handler.log.Error("recording checkout idempotency receipt", "err", err, "order_id", placed.ID)
		}
	}
	return &checkoutOutput{Body: response}, nil
}

// ---- get ----------------------------------------------------------------------------------

type orderIDInput struct {
	ID string `path:"id" format:"uuid" doc:"Order id"`
}

type getOrderOutput struct {
	Body orderResponse
}

func (handler *OrderHandler) get(ctx context.Context, input *orderIDInput) (*getOrderOutput, error) {
	orderID, err := parseUUID(input.ID, "id")
	if err != nil {
		return nil, toHumaError(handler.log, err)
	}
	caller, ok := userFromContext(ctx)
	if !ok {
		return nil, toHumaError(handler.log, &badRequestError{msg: "authentication required"})
	}
	placed, err := handler.orders.Get(ctx, orderID)
	if err != nil {
		return nil, toHumaError(handler.log, err)
	}
	if !handler.mayView(caller, placed) {
		return nil, toHumaError(handler.log, &forbiddenError{msg: "this order is not yours to view"})
	}

	response := toOrderResponse(placed)
	payment, err := handler.ledger.ProductPaymentForOrder(ctx, orderID)
	if err == nil {
		response.Payment = handler.paymentResponse(ctx, payment)
	} else if !errors.Is(err, ledger.ErrPaymentNotFound) {
		return nil, toHumaError(handler.log, err)
	}
	return &getOrderOutput{Body: response}, nil
}

// mayView allows the order's own customer, or an admin, to see it. Anyone else — including an
// authenticated customer who is simply not this order's owner — is refused: the exact scenario
// "a customer cannot check out someone else's order" guards, since checking out never lets a
// caller name a customer id, but reading an order by its (guessable, sequential-looking-enough)
// id does.
func (handler *OrderHandler) mayView(caller auth.AuthedUser, placed order.Order) bool {
	switch caller.Role {
	case identity.RoleAdmin:
		return true
	case identity.RoleCustomer:
		return caller.ID == placed.CustomerID
	case identity.RoleTechnician:
		// A product order has no technician of its own to authorize (that arrives only with
		// C3's delivery booking) — a technician has no business here.
		return false
	default:
		return false
	}
}

// paymentResponse renders a ledger.ProductPayment the same way payments.go renders a
// ledger.Collection: the link only while there is still money to collect.
func (handler *OrderHandler) paymentResponse(ctx context.Context, payment ledger.ProductPayment) *orderPaymentResponse {
	response := &orderPaymentResponse{
		Reference: payment.Reference,
		Amount:    payment.Amount.Rupees(),
		Status:    payment.Status.String(),
	}
	if payment.Status == ledger.PaymentPending {
		response.PaymentLink = handler.paymentLink(ctx, payment)
	}
	return response
}

// paymentLink mirrors PaymentHandler.paymentLink (payments.go) exactly, for a product order's
// collection instead of a booking's.
func (handler *OrderHandler) paymentLink(ctx context.Context, payment ledger.ProductPayment) string {
	if handler.razorpay == nil || !handler.razorpay.Configured() {
		return handler.upiLink(payment)
	}
	if payment.PaymentLinkURL != "" {
		return payment.PaymentLinkURL
	}
	description := "SETHU-CARE order payment"
	url, err := handler.razorpay.CreatePaymentLink(ctx, payment.Amount.Paise(), payment.Reference, description)
	if err != nil {
		handler.log.Error("creating razorpay payment link for order", "err", err)
		return handler.upiLink(payment) // degrade gracefully
	}
	if err := handler.ledger.SetPaymentLink(ctx, payment.Reference, url); err != nil {
		handler.log.Error("persisting razorpay payment link for order", "err", err)
	}
	return url
}

// upiLink mirrors PaymentHandler.upiLink (payments.go): the fallback when Razorpay is not
// configured, tagged with our own reference so the (manual, in that mode) capture maps back.
func (handler *OrderHandler) upiLink(payment ledger.ProductPayment) string {
	query := url.Values{}
	query.Set("pa", handler.upiVPA)
	query.Set("pn", handler.upiPayee)
	query.Set("am", payment.Amount.Rupees())
	query.Set("cu", "INR")
	query.Set("tn", "SETHU-CARE order payment")
	query.Set("tr", payment.Reference)
	return "upi://pay?" + query.Encode()
}
