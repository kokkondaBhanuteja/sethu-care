package httpapi

import (
	"errors"
	"net/http"

	"github.com/kokkondaBhanuteja/sethu-care/internal/address"
	"github.com/kokkondaBhanuteja/sethu-care/internal/adminaccount"
	"github.com/kokkondaBhanuteja/sethu-care/internal/alert"
	"github.com/kokkondaBhanuteja/sethu-care/internal/audit"
	"github.com/kokkondaBhanuteja/sethu-care/internal/booking"
	"github.com/kokkondaBhanuteja/sethu-care/internal/catalog"
	"github.com/kokkondaBhanuteja/sethu-care/internal/identity"
	"github.com/kokkondaBhanuteja/sethu-care/internal/ledger"
	"github.com/kokkondaBhanuteja/sethu-care/internal/ops"
	"github.com/kokkondaBhanuteja/sethu-care/internal/order"
	"github.com/kokkondaBhanuteja/sethu-care/internal/providerops"
	"github.com/kokkondaBhanuteja/sethu-care/internal/push"
	"github.com/kokkondaBhanuteja/sethu-care/internal/rescue"
	"github.com/kokkondaBhanuteja/sethu-care/internal/reviews"
	"github.com/kokkondaBhanuteja/sethu-care/internal/verification"
)

// badRequestError is a 400 raised by the transport layer itself — bad JSON, a non-uuid path,
// an unknown action. Domain errors are mapped separately, below.
type badRequestError struct{ msg string }

func (badRequest *badRequestError) Error() string { return badRequest.msg }

// forbiddenError is a 403 raised by the transport layer for an authorization rule that depends
// on the request's own data (e.g. this caller is neither the booking's customer nor its
// assigned technician), as opposed to a role gate the middleware already enforces.
type forbiddenError struct{ msg string }

func (forbidden *forbiddenError) Error() string { return forbidden.msg }

// classify is the ONE place domain errors become HTTP status codes, shared by toHumaError so a
// new error type is mapped once, here, rather than in every handler.
//
// GO LESSON — errors.As walks the wrapped-error chain, so this works even though the service
// wraps its errors with fmt.Errorf("...: %w", err) on the way up.
func classify(err error) (int, string) {
	// Identity/auth errors first, via their own mapper, so that package's errors stay with it.
	if status, msg, ok := classifyAuth(err); ok {
		return status, msg
	}

	var conflict *booking.ConflictError
	var scheduleConflict *booking.ScheduleConflictError
	var cancelWindowClosed *booking.CancelWindowClosedError
	var outsideHours *booking.OutsideOperatingHoursError
	var illegal *booking.IllegalTransitionError
	var forbidden *booking.ForbiddenError
	var transportForbidden *forbiddenError
	var badReq *badRequestError
	var staleProvider *providerops.StaleVersionError
	var providerDecided *providerops.AlreadyDecidedError
	var unresolvedJobs *providerops.UnresolvedJobsError
	var approvalBlocked *providerops.ApprovalBlockedError

	var staleVersion *rescue.StaleVersionError
	var undoWindowClosed *rescue.UndoWindowClosedError
	var notUndoable *rescue.NotUndoableError
	var terminalState *rescue.TerminalStateError
	var tooEarly *rescue.TooEarlyError
	var notEligible *rescue.NotEligibleError
	var evidence *rescue.EvidenceError
	var capExceeded *rescue.CapExceededError
	var rescueValidation *rescue.ValidationError
	var rateLimited *rescue.RateLimitedError

	switch {
	case errors.As(err, &forbidden),
		errors.As(err, &transportForbidden),
		errors.Is(err, reviews.ErrNotYourBooking),
		errors.Is(err, ledger.ErrNotYourCustody),
		errors.Is(err, verification.ErrNotAssignedTechnician),
		errors.Is(err, order.ErrAddressNotOwned):
		// The caller is authenticated but not allowed to perform this action on this booking.
		return http.StatusForbidden, err.Error()

	case errors.Is(err, ledger.ErrAlreadyDeposited):
		return http.StatusConflict, err.Error()

	case errors.Is(err, ledger.ErrNoCustody):
		return http.StatusUnprocessableEntity, err.Error()

	case errors.Is(err, ledger.ErrPaymentNotFound):
		return http.StatusNotFound, err.Error()

	case errors.Is(err, reviews.ErrAlreadyReviewed):
		return http.StatusConflict, err.Error()

	case errors.Is(err, reviews.ErrNotReviewable):
		return http.StatusUnprocessableEntity, err.Error()

	case errors.Is(err, reviews.ErrInvalidRating):
		return http.StatusBadRequest, err.Error()

	case errors.Is(err, booking.ErrBookingNotFound),
		errors.Is(err, booking.ErrVariantNotFound),
		errors.Is(err, catalog.ErrServiceNotFound),
		errors.Is(err, catalog.ErrCategoryNotFound),
		errors.Is(err, ops.ErrTechnicianNotFound),
		errors.Is(err, reviews.ErrBookingNotFound),
		errors.Is(err, verification.ErrBookingNotFound),
		errors.Is(err, alert.ErrAlertNotFound),
		errors.Is(err, audit.ErrEntryNotFound),
		errors.Is(err, catalog.ErrProductModelNotFound),
		errors.Is(err, order.ErrProductNotFound),
		errors.Is(err, order.ErrOrderNotFound):
		return http.StatusNotFound, err.Error()

	case errors.Is(err, catalog.ErrProductModelDuplicate),
		errors.Is(err, catalog.ErrSerialNumberTaken):
		// The record already exists — retriable by choosing a different brand/model or
		// serial number, not a client bug.
		return http.StatusConflict, err.Error()

	case errors.Is(err, catalog.ErrProductRequiresImage):
		// Well-formed request the domain refuses: the product_models_sellable_requires_image
		// trigger (00031_product_catalogue_and_images.sql) is the actual enforcement point;
		// this is its status-code mapping.
		return http.StatusUnprocessableEntity, err.Error()

	case errors.Is(err, order.ErrInsufficientStock):
		// Well-formed and nothing wrong with the request — stock ran out between browsing and
		// checkout (order.ErrInsufficientStock's own doc explains why this is a CHECK, not a
		// reservation, and is an acknowledged race rather than a bug).
		return http.StatusUnprocessableEntity, err.Error()

	case errors.Is(err, address.ErrInvalidCoordinates),
		errors.Is(err, address.ErrInvalidAddress):
		return http.StatusBadRequest, err.Error()

	case errors.As(err, &conflict):
		// Someone moved the booking between the read and the write. Retriable.
		return http.StatusConflict, err.Error()

	case errors.As(err, &scheduleConflict):
		// Assigning would double-book the technician's time window. Pick another tech/slot.
		return http.StatusConflict, err.Error()

	case errors.As(err, &cancelWindowClosed):
		// The customer's cancellation window closed and a technician is already committed.
		// 409, not 403: their role never changed and this was permitted moments ago — the
		// request conflicts with where the booking has moved to. Matches how the codebase
		// already reports a passed deadline (rescue.UndoWindowClosedError).
		return http.StatusConflict, err.Error()

	case errors.As(err, &illegal):
		// The action is not legal from the booking's current state. The request was
		// well-formed but cannot be applied — 422, not 400.
		return http.StatusUnprocessableEntity, err.Error()

	case errors.Is(err, booking.ErrVariantInactive),
		// Well-formed, and the customer did nothing wrong — we simply do not cover their area.
		errors.Is(err, booking.ErrAreaNotServiceable):
		return http.StatusUnprocessableEntity, err.Error()

	case errors.As(err, &outsideHours):
		// Closed for the night. Same shape as the coverage refusal: nothing is wrong with the
		// request, we are simply not open. The message carries the opening time so the app can
		// say when to come back rather than only that it failed.
		return http.StatusUnprocessableEntity, err.Error()

	case errors.Is(err, booking.ErrAddressNotFound):
		return http.StatusNotFound, err.Error()

	case errors.Is(err, booking.ErrInvalidQuantity),
		errors.Is(err, push.ErrInvalidPlatform),
		errors.Is(err, order.ErrInvalidQuantity),
		errors.Is(err, order.ErrEmptyCart),
		errors.Is(err, order.ErrAddressRequired),
		errors.As(err, &badReq):
		return http.StatusBadRequest, err.Error()

	case errors.Is(err, ops.ErrInvalidCursor),
		errors.Is(err, booking.ErrInvalidCursor),
		errors.Is(err, audit.ErrInvalidCursor),
		errors.Is(err, alert.ErrInvalidCursor),
		errors.Is(err, providerops.ErrInvalidCursor):
		// A cursor the server did not mint — a truncated copy-paste, never a server fault.
		return http.StatusBadRequest, err.Error()

	// The rescue console's designed failures. The transport layer additionally builds the
	// declared error BODIES for these (adminActionError, admin_booking_actions.go); this
	// mapping is the status authority and the fallback for any path that skips it.
	case errors.As(err, &staleVersion), errors.As(err, &undoWindowClosed),
		errors.As(err, &notUndoable), errors.As(err, &terminalState),
		errors.As(err, &tooEarly):
		return http.StatusConflict, err.Error()

	case errors.As(err, &notEligible), errors.As(err, &evidence),
		errors.As(err, &capExceeded), errors.As(err, &rescueValidation):
		return http.StatusUnprocessableEntity, err.Error()

	case errors.As(err, &rateLimited):
		return http.StatusTooManyRequests, err.Error()

	case errors.Is(err, providerops.ErrProviderNotFound),
		errors.Is(err, providerops.ErrApplicationNotFound):
		return http.StatusNotFound, err.Error()

	case errors.As(err, &staleProvider),
		errors.As(err, &providerDecided),
		errors.Is(err, providerops.ErrApplicationDecided),
		errors.Is(err, identity.ErrPhoneAlreadyRegistered):
		// The record moved (or was decided, or the phone was claimed) since it was read.
		// The provider handlers shape the designed conflict bodies before reaching here;
		// this mapping is the safety net for any other path.
		return http.StatusConflict, err.Error()

	case errors.As(err, &unresolvedJobs),
		errors.As(err, &approvalBlocked),
		errors.Is(err, providerops.ErrDurationRequired),
		errors.Is(err, providerops.ErrNotRestricted),
		errors.Is(err, providerops.ErrNoteTooShort),
		errors.Is(err, providerops.ErrNoDocumentsRequested),
		errors.Is(err, providerops.ErrNotAvailableForDuty):
		// Well-formed requests the domain refuses — the console renders each as its
		// designed validation state. ErrNotAvailableForDuty is POST /me/availability's own:
		// a BLOCKED or live-SUSPENDED technician tried to go online.
		return http.StatusUnprocessableEntity, err.Error()

	case errors.Is(err, adminaccount.ErrAccountNotFound),
		errors.Is(err, adminaccount.ErrDeviceNotFound):
		// The admin console's account context. Its DESIGNED failures (401/403/423/…)
		// carry declared bodies and are mapped in adminAuthError before reaching here.
		return http.StatusNotFound, err.Error()

	case errors.Is(err, adminaccount.ErrInvalidSetting),
		errors.Is(err, adminaccount.ErrDiagnosticsPII):
		// Well-formed but unapplicable: a malformed HH:mm, or a diagnostics payload
		// carrying customer PII (the consent notice promises exactly this rejection).
		return http.StatusUnprocessableEntity, err.Error()

	default:
		return http.StatusInternalServerError, err.Error()
	}
}
