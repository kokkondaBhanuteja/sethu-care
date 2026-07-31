package httpapi

import (
	"context"
	"log/slog"
	"net/http"

	"github.com/danielgtaylor/huma/v2"

	"github.com/kokkondaBhanuteja/sethu-care/internal/push"
)

// DeviceHandler owns push-token registration.
//
// Not role-gated to TECHNICIAN: the customer app will register tokens too, and a token is scoped to
// the caller's own user id in every case, so there is nothing a customer could reach that is not
// theirs.
type DeviceHandler struct {
	devices *push.Service
	log     *slog.Logger
}

func NewDeviceHandler(devices *push.Service, log *slog.Logger) *DeviceHandler {
	return &DeviceHandler{devices: devices, log: log}
}

func (handler *DeviceHandler) RegisterHuma(api huma.API) {
	huma.Register(api, huma.Operation{
		OperationID: "registerDevice", Method: http.MethodPost, Path: "/me/devices",
		Summary: "Register this device for push", Tags: []string{"Devices"},
		DefaultStatus: http.StatusNoContent, Security: bearerSecurity(),
	}, handler.register)
	huma.Register(api, huma.Operation{
		OperationID: "unregisterDevice", Method: http.MethodDelete, Path: "/me/devices/{token}",
		Summary: "Stop sending push to this device", Tags: []string{"Devices"},
		DefaultStatus: http.StatusNoContent, Security: bearerSecurity(),
	}, handler.unregister)
}

type registerDeviceInput struct {
	Body struct {
		Platform string `json:"platform" enum:"ios,android,web"`
		Token    string `json:"token" minLength:"1"`
	}
}

func (handler *DeviceHandler) register(ctx context.Context, input *registerDeviceInput) (*struct{}, error) {
	caller, ok := userFromContext(ctx)
	if !ok {
		return nil, toHumaError(handler.log, &badRequestError{msg: "authentication required"})
	}
	if err := handler.devices.Register(ctx, caller.ID, input.Body.Platform, input.Body.Token); err != nil {
		return nil, toHumaError(handler.log, err)
	}
	return nil, nil
}

type unregisterDeviceInput struct {
	Token string `path:"token"`
}

func (handler *DeviceHandler) unregister(ctx context.Context, input *unregisterDeviceInput) (*struct{}, error) {
	if _, ok := userFromContext(ctx); !ok {
		return nil, toHumaError(handler.log, &badRequestError{msg: "authentication required"})
	}
	// Deleting by token alone is deliberate: the token IS the device, a caller can only know their
	// own, and a sign-out that fails because the row was already reassigned would leave a live
	// token on a handed-over handset.
	if err := handler.devices.Unregister(ctx, input.Token); err != nil {
		return nil, toHumaError(handler.log, err)
	}
	return nil, nil
}
