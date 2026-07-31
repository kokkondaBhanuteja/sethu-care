package httpapi

import (
	"context"
	"log/slog"
	"net/http"
	"time"

	"github.com/danielgtaylor/huma/v2"

	"github.com/kokkondaBhanuteja/sethu-care/internal/identity"
	"github.com/kokkondaBhanuteja/sethu-care/internal/providerops"
)

// ProfileHandler serves the technician's own state. It is the READ half of /me/availability,
// which is write-only — and without it every fallback is wrong: assume offline and an online
// technician toggles themselves off; assume online and they wait for work that is not coming;
// remember it locally and it drifts, actively so once ops forces them offline.
type ProfileHandler struct {
	providers *providerops.Service
	log       *slog.Logger
}

func NewProfileHandler(providers *providerops.Service, log *slog.Logger) *ProfileHandler {
	return &ProfileHandler{providers: providers, log: log}
}

func (handler *ProfileHandler) RegisterHuma(api huma.API) {
	huma.Register(api, huma.Operation{
		OperationID: "myProfile", Method: http.MethodGet, Path: "/me/profile",
		Summary: "My availability and standing", Tags: []string{"Auth"},
		Security: bearerSecurity(), Metadata: roleMetadata(identity.RoleTechnician),
	}, handler.myProfile)
}

type myProfileOutput struct {
	Body struct {
		Online bool `json:"online"`
		// Standing is the ENUM ONLY. The reason code and the ops note are deliberately absent —
		// see providerops.TechnicianSelfState.
		Standing       string     `json:"standing" enum:"ACTIVE,SUSPENDED,BLOCKED"`
		SuspendedUntil *time.Time `json:"suspended_until,omitempty"`
	}
}

func (handler *ProfileHandler) myProfile(ctx context.Context, _ *struct{}) (*myProfileOutput, error) {
	caller, ok := userFromContext(ctx)
	if !ok {
		return nil, toHumaError(handler.log, &badRequestError{msg: "authentication required"})
	}
	state, err := handler.providers.SelfState(ctx, caller.ID)
	if err != nil {
		return nil, toHumaError(handler.log, err)
	}
	out := &myProfileOutput{}
	out.Body.Online = state.Online
	out.Body.Standing = string(state.Standing)
	out.Body.SuspendedUntil = state.SuspendedUntil
	return out, nil
}
