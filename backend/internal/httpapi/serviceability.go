package httpapi

import (
	"context"
	"log/slog"
	"net/http"

	"github.com/danielgtaylor/huma/v2"

	"github.com/kokkondaBhanuteja/sethu-care/internal/serviceability"
)

// ServiceabilityHandler exposes the coverage check the customer app runs before booking.
type ServiceabilityHandler struct {
	areas *serviceability.Service
	log   *slog.Logger
}

func NewServiceabilityHandler(areas *serviceability.Service, log *slog.Logger) *ServiceabilityHandler {
	return &ServiceabilityHandler{areas: areas, log: log}
}

// RegisterHuma registers the coverage check. UNAUTHENTICATED on purpose, like the catalog browse
// routes: a customer must be able to find out whether we come to their area before being asked to
// create an account. It reveals only which pincodes we serve, which is public commercial
// information the marketing site states anyway.
func (handler *ServiceabilityHandler) RegisterHuma(api huma.API) {
	huma.Register(api, huma.Operation{
		OperationID: "checkServiceability", Method: http.MethodGet, Path: "/serviceability/{pincode}",
		Summary: "Check whether we serve a pincode", Tags: []string{"Catalog"},
	}, handler.check)
}

type checkServiceabilityInput struct {
	Pincode string `path:"pincode" doc:"Six-digit Indian pincode."`
}

type serviceabilityResponse struct {
	City string `json:"city,omitempty" doc:"Canonical name for the area. Empty when unknown — display only, never a second serviceability signal."`
	// Pincode is echoed so a client that fired several lookups can match answers to requests
	// without tracking them itself.
	Pincode     string `json:"pincode"`
	Serviceable bool   `json:"serviceable" doc:"Whether a booking may be placed at this pincode. The only field to branch on."`
}

type serviceabilityOutput struct {
	Body serviceabilityResponse
}

func (handler *ServiceabilityHandler) check(ctx context.Context, input *checkServiceabilityInput) (*serviceabilityOutput, error) {
	area, err := handler.areas.ForPincode(ctx, input.Pincode)
	if err != nil {
		return nil, toHumaError(handler.log, err)
	}
	return &serviceabilityOutput{Body: serviceabilityResponse{
		City:        area.City,
		Pincode:     area.Pincode,
		Serviceable: area.Serviceable,
	}}, nil
}
