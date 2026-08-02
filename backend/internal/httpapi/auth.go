package httpapi

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"regexp"

	"github.com/danielgtaylor/huma/v2"

	"github.com/kokkondaBhanuteja/sethu-care/internal/auth"
	"github.com/kokkondaBhanuteja/sethu-care/internal/identity"
	"github.com/kokkondaBhanuteja/sethu-care/internal/providerops"
	"github.com/kokkondaBhanuteja/sethu-care/internal/sms"
	"github.com/kokkondaBhanuteja/sethu-care/internal/verification"
)

// e164ish is a pragmatic phone check: a leading + and 8–15 digits. Full validation belongs
// to the SMS provider; this just rejects obvious junk before we store a challenge.
var e164ish = regexp.MustCompile(`^\+[1-9][0-9]{7,14}$`)

// AuthHandler serves OTP login. devEcho, when true, returns the OTP code in the response and
// logs it — a dev convenience, since there is no SMS provider yet. It MUST be false in
// production, or every login code is handed straight to the caller.
type AuthHandler struct {
	identity  *identity.Service
	providers *providerops.Service
	signer    *auth.Signer
	otpSender sms.Sender
	log       *slog.Logger
	devEcho   bool
}

func NewAuthHandler(identityService *identity.Service, providerService *providerops.Service, signer *auth.Signer, otpSender sms.Sender, log *slog.Logger, devEcho bool) *AuthHandler {
	return &AuthHandler{identity: identityService, providers: providerService, signer: signer, otpSender: otpSender, log: log, devEcho: devEcho}
}

func (handler *AuthHandler) RegisterHuma(api huma.API) {
	huma.Register(api, huma.Operation{
		OperationID: "requestOTP", Method: http.MethodPost, Path: "/auth/otp",
		Summary: "Request a login OTP", Tags: []string{"Auth"},
	}, handler.requestOTP)
	huma.Register(api, huma.Operation{
		OperationID: "verifyOTP", Method: http.MethodPost, Path: "/auth/verify",
		Summary: "Verify a login OTP and receive a token", Tags: []string{"Auth"},
	}, handler.verifyOTP)
	// No role metadata: any authenticated user may refresh their own session. It re-reads the
	// role from the database rather than re-signing the presented one, so a technician cannot
	// refresh into a customer session or vice versa, and a demoted user cannot keep their old
	// authority alive by refreshing.
	huma.Register(api, huma.Operation{
		OperationID: "refreshSession", Method: http.MethodPost, Path: "/auth/refresh",
		Summary: "Exchange a valid token for a fresh one", Tags: []string{"Auth"},
		Security: bearerSecurity(),
	}, handler.refreshSession)
	huma.Register(api, huma.Operation{
		OperationID: "deleteAccount", Method: http.MethodDelete, Path: "/me",
		Summary: "Delete my account", Tags: []string{"Auth"}, DefaultStatus: http.StatusNoContent,
		Security: bearerSecurity(),
	}, handler.deleteAccount)
	huma.Register(api, huma.Operation{
		OperationID: "setAvailability", Method: http.MethodPost, Path: "/me/availability",
		Summary: "Set my online availability", Tags: []string{"Auth"},
		Security: bearerSecurity(), Metadata: roleMetadata(identity.RoleTechnician),
	}, handler.setAvailability)
}

type availabilityRequest struct {
	Online bool `json:"online"`
}

type setAvailabilityInput struct {
	Body availabilityRequest
}

type setAvailabilityOutput struct {
	Body struct {
		Online bool `json:"online"`
	}
}

// setAvailability flips the caller technician's online status — the provider app's online/offline
// switch. The technician is the authenticated caller, so one cannot change another's availability.
//
// Routed through providerops rather than straight to identity: identity is a CORE and must not
// import providerops (a consumer — importing it back would also be a literal Go import cycle,
// since providerops already imports identity), so the standing check that refuses a BLOCKED or
// live-SUSPENDED technician cannot live inside identity.SetAvailability. providerops already owns
// standing (provider_admin_states) AND already calls identity.SetAvailabilityIn on this package's
// behalf (see ForceOffline) — extending that with the technician's own toggle keeps the standing
// rule where the domain owns it, per this package's own CLAUDE.md ("no business logic outside
// classify" for the transport layer), rather than duplicating it here in the handler.
func (handler *AuthHandler) setAvailability(ctx context.Context, input *setAvailabilityInput) (*setAvailabilityOutput, error) {
	caller, ok := userFromContext(ctx)
	if !ok {
		return nil, toHumaError(handler.log, &badRequestError{msg: "authentication required"})
	}
	if err := handler.providers.SetAvailability(ctx, caller.ID, input.Body.Online); err != nil {
		return nil, toHumaError(handler.log, err)
	}
	out := &setAvailabilityOutput{}
	out.Body.Online = input.Body.Online
	return out, nil
}

// deleteAccountOutput has no body — a 204 No Content on success.
type deleteAccountOutput struct{}

func (handler *AuthHandler) deleteAccount(ctx context.Context, _ *struct{}) (*deleteAccountOutput, error) {
	caller, ok := userFromContext(ctx)
	if !ok {
		return nil, toHumaError(handler.log, &badRequestError{msg: "authentication required"})
	}
	if err := handler.identity.DeleteAccount(ctx, caller.ID); err != nil {
		return nil, toHumaError(handler.log, err)
	}
	return &deleteAccountOutput{}, nil
}

type otpRequest struct {
	Phone string `json:"phone"`
}

type otpResponse struct {
	Sent bool `json:"sent"`
	// DevCode is populated ONLY when devEcho is on. omitempty keeps it out of prod responses.
	DevCode string `json:"dev_code,omitempty"`
}

type requestOTPInput struct {
	Body otpRequest
}

type requestOTPOutput struct {
	Body otpResponse
}

func (handler *AuthHandler) requestOTP(ctx context.Context, input *requestOTPInput) (*requestOTPOutput, error) {
	if !e164ish.MatchString(input.Body.Phone) {
		return nil, toHumaError(handler.log, &badRequestError{msg: "phone must be E.164, e.g. +919000000001"})
	}
	code, err := handler.identity.RequestOTP(ctx, input.Body.Phone)
	if err != nil {
		return nil, toHumaError(handler.log, err)
	}

	// Deliver the code by SMS — except to the reserved review number, which cannot receive one
	// (that is why the bypass exists). A send failure is fatal in production (the user can't log in
	// without the code); in dev it is only logged, because the code is echoed below anyway.
	if handler.otpSender != nil && !handler.identity.IsDemoPhone(input.Body.Phone) {
		if err := handler.otpSender.SendOTP(ctx, input.Body.Phone, code); err != nil {
			handler.log.Error("sending login otp", "err", err)
			if !handler.devEcho {
				return nil, huma.Error502BadGateway("could not send the verification code; please try again")
			}
		}
	}

	// In dev, make the code reachable without an SMS provider. Never in production.
	out := &requestOTPOutput{Body: otpResponse{Sent: true}}
	if handler.devEcho {
		handler.log.Info("DEV otp issued", "phone", input.Body.Phone, "code", code)
		out.Body.DevCode = code
	}
	return out, nil
}

type verifyRequest struct {
	Phone string `json:"phone"`
	Code  string `json:"code"`
	// Audience is which app is signing in. ABSENT MEANS CUSTOMER — see identity.ParseAudience.
	Audience string `json:"audience,omitempty" enum:"customer,technician" doc:"Which app is signing in. Absent means customer."`
}

type verifyResponse struct {
	Token string `json:"token"`
	Role  string `json:"role"`
	Name  string `json:"name"`
}

type verifyOTPInput struct {
	Body verifyRequest
}

type verifyOTPOutput struct {
	Body verifyResponse
}

func (handler *AuthHandler) verifyOTP(ctx context.Context, input *verifyOTPInput) (*verifyOTPOutput, error) {
	audience, err := identity.ParseAudience(input.Body.Audience)
	if err != nil {
		return nil, toHumaError(handler.log, &badRequestError{msg: err.Error()})
	}
	user, err := handler.identity.VerifyOTP(ctx, input.Body.Phone, input.Body.Code, audience)
	if err != nil {
		return nil, toHumaError(handler.log, err)
	}
	token, err := handler.signer.Issue(auth.AuthedUser{ID: user.ID, Role: user.Role})
	if err != nil {
		return nil, toHumaError(handler.log, err)
	}
	return &verifyOTPOutput{Body: verifyResponse{Token: token, Role: user.Role.String(), Name: user.Name}}, nil
}

// refreshSession mints a new token for the caller the presented one already authenticated.
//
// It reuses verifyResponse rather than declaring a session shape of its own, so the client has one
// mapper for "here is your session" no matter which endpoint produced it.
//
// KNOWN LIMIT, inherited from the admin refresh this mirrors: there is no refresh-token rotation
// and no revocation list, so a stolen bearer can be renewed for as long as it keeps being
// refreshed. Deactivating the user is the only revocation that exists — which is exactly why
// UserByID re-reads is_active instead of trusting the token.
func (handler *AuthHandler) refreshSession(ctx context.Context, _ *struct{}) (*verifyOTPOutput, error) {
	caller, ok := userFromContext(ctx)
	if !ok {
		return nil, toHumaError(handler.log, &badRequestError{msg: "authentication required"})
	}
	user, err := handler.identity.UserByID(ctx, caller.ID)
	if err != nil {
		return nil, toHumaError(handler.log, err)
	}
	token, err := handler.signer.Issue(auth.AuthedUser{ID: user.ID, Role: user.Role})
	if err != nil {
		return nil, toHumaError(handler.log, err)
	}
	return &verifyOTPOutput{Body: verifyResponse{Token: token, Role: user.Role.String(), Name: user.Name}}, nil
}

// classifyAuth maps identity/auth errors to status codes. It is called from the shared
// classify() so all error mapping stays in one path.
func classifyAuth(err error) (int, string, bool) {
	switch {
	case errors.Is(err, identity.ErrOtpRateLimited):
		return http.StatusTooManyRequests, err.Error(), true
	case errors.Is(err, identity.ErrUserNotFound),
		errors.Is(err, identity.ErrAccountDeactivated):
		// Refresh only. The token is well-formed and signed but names somebody who no longer
		// exists or has been switched off, so the session is over — 401, and deliberately the
		// same answer for both, since which one it is is not the caller's business.
		return http.StatusUnauthorized, "session is no longer valid", true
	case errors.Is(err, identity.ErrOtpInvalid),
		errors.Is(err, identity.ErrOtpTooManyAttempts),
		errors.Is(err, verification.ErrOtpInvalid),
		errors.Is(err, verification.ErrOtpTooManyAttempts):
		// A bad or exhausted OTP — for login OR for a job's start/completion.
		return http.StatusUnauthorized, err.Error(), true
	default:
		return 0, "", false
	}
}
