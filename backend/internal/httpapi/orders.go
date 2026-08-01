package httpapi

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"net/url"

	"github.com/danielgtaylor/huma/v2"

	"github.com/kokkondaBhanuteja/sethu-care/internal/auth"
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
	upiVPA   string
	upiPayee string
	log      *slog.Logger
}

func NewOrderHandler(orderService *order.Service, ledgerService *ledger.Service, razorpayClient *razorpay.Client, upiVPA, upiPayee string, log *slog.Logger) *OrderHandler {
	return &OrderHandler{orders: orderService, ledger: ledgerService, razorpay: razorpayClient, upiVPA: upiVPA, upiPayee: upiPayee, log: log}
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
}

type checkoutInput struct {
	Body checkoutRequest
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

	placed, err := handler.orders.Checkout(ctx, order.CheckoutInput{CustomerID: caller.ID, Lines: lines})
	if err != nil {
		return nil, toHumaError(handler.log, err)
	}

	payment, err := handler.ledger.OpenProductOrderPayment(ctx, placed.ID, placed.Total, caller.ID)
	if err != nil {
		return nil, toHumaError(handler.log, err)
	}

	response := toOrderResponse(placed)
	response.Payment = handler.paymentResponse(ctx, payment)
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
