package booking

// The customer's live-booking read model. `View` answers "what state is this in and what may I
// do next"; `Detail` answers "what does the customer see while they wait" — the service they
// bought, where it is happening, who is coming, and what there is to pay.
//
// It is a read model, not an aggregate: nothing here is authoritative, and every field is a
// projection of rows the booking already owns or joins to.

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/kokkondaBhanuteja/sethu-care/internal/identity"
	"github.com/kokkondaBhanuteja/sethu-care/internal/money"
	"github.com/kokkondaBhanuteja/sethu-care/internal/storage/sqlcgen"
)

// Technician is who is coming — the customer's trust card.
type Technician struct {
	ID         uuid.UUID
	Name       string
	EmployeeID string
	PhotoURL   string
	Rating     float64
	// RatingCount is what separates "no reviews yet" from "genuinely five stars". The stored
	// rating defaults to 5.00, so a client that renders it without checking this count is
	// showing a perfect score nobody earned.
	RatingCount int32
}

// Detail is the whole live-booking read.
type Detail struct {
	ID         uuid.UUID
	OrderID    uuid.UUID
	State      State
	CustomerID uuid.UUID

	// CustomerName/CustomerPhone are the customer's own contact details. DetailFor only ever
	// returns a Detail to a party to the booking (see visibleTo below) — the customer themselves,
	// the assigned technician, or an admin — so there is no caller who could read someone else's
	// contact details through this field. The assigned technician needs the phone to reach the
	// customer at the door, the same reason Job (ListForTechnician/JobForTechnician) already
	// carries it; a customer seeing their own name and number back is harmless.
	//
	// CustomerPhone is "" once the customer has anonymised their account (see the query comment on
	// GetBookingDetail) rather than the scrubbed bookkeeping token — a technician still on that job
	// gets an honest "no number", not a string that looks like a phone number but cannot be dialled.
	// CustomerName is not blanked the same way: the scrub already replaces it with "Deleted user",
	// which is the correct, honest thing to display.
	CustomerName  string
	CustomerPhone string

	ServiceName string
	Address     string
	QuotedTotal money.Money
	// ListTotal is the pre-discount price — see Created.ListTotal for why it is always populated.
	ListTotal money.Money

	// Technician is nil until dispatch assigns one.
	Technician *Technician

	// StateSince is when the booking last entered its current state, so the client can stamp
	// each stage without keeping its own clock.
	StateSince   *time.Time
	ScheduledFor *time.Time
	CreatedAt    time.Time

	// CancellableUntil is the customer's cancellation deadline. The live screen renders its
	// countdown from this, never from a client-side timer started at booking time.
	CancellableUntil *time.Time

	PaymentReference string
	PaymentStatus    string

	Version        int32
	AllowedActions []Action
}

// DetailFor reads the live-booking detail for one actor, refusing anyone who is not a party to
// the booking. Same authorisation rule as GetFor — this payload carries the customer's address
// and the technician's identity, so it must never be readable by id alone.
func (service *Service) DetailFor(ctx context.Context, bookingID, actorID uuid.UUID, role identity.Role) (Detail, error) {
	row, err := sqlcgen.New(service.pool).GetBookingDetail(ctx, bookingID)
	if errors.Is(err, pgx.ErrNoRows) {
		return Detail{}, ErrBookingNotFound
	}
	if err != nil {
		return Detail{}, fmt.Errorf("reading booking detail: %w", err)
	}

	state, err := ParseState(row.State)
	if err != nil {
		return Detail{}, err
	}

	// Reuse View's rule rather than restating it, so the two reads can never disagree about who
	// may see a booking.
	gate := View{CustomerID: row.CustomerID, TechnicianID: row.TechnicianID}
	if !gate.visibleTo(actorID, role) {
		return Detail{}, &ForbiddenError{Role: role, Reason: "not a party to this booking"}
	}

	detail := Detail{
		ID:               row.ID,
		OrderID:          row.OrderID,
		State:            state,
		CustomerID:       row.CustomerID,
		CustomerName:     row.CustomerName,
		CustomerPhone:    row.CustomerPhone,
		ServiceName:      row.ServiceName,
		Address:          joinAddress(row.AddressLine1, row.AddressLine2, row.AddressCity),
		QuotedTotal:      row.QuotedTotalPaise,
		ListTotal:        row.ListTotalPaise,
		CreatedAt:        row.CreatedAt.Time,
		PaymentReference: row.PaymentReference,
		PaymentStatus:    row.PaymentStatus,
		Version:          int32(row.Version),
		CancellableUntil: timePointer(row.CancellableUntil),
		AllowedActions:   AllowedActions(state),
	}
	// Same reason as GetFor: the machine says CANCEL is legal from ASSIGNED, only the guard in
	// Apply knows the customer's window has closed on a committed job. Advertising it here would
	// render a button that always 409s. `Technician` is set below, so test the row directly.
	if role == identity.RoleCustomer &&
		customerCancelClosed(time.Now(), detail.CancellableUntil, row.TechnicianID != nil) {
		detail.AllowedActions = withoutCancel(detail.AllowedActions)
	}
	if row.StateSince.Valid {
		stateSince := row.StateSince.Time
		detail.StateSince = &stateSince
	}
	if row.ScheduledFor.Valid {
		scheduledFor := row.ScheduledFor.Time
		detail.ScheduledFor = &scheduledFor
	}
	if row.TechnicianID != nil {
		detail.Technician = &Technician{
			ID:          *row.TechnicianID,
			Name:        row.TechnicianName,
			EmployeeID:  row.TechnicianEmployeeID,
			PhotoURL:    row.TechnicianPhotoUrl,
			Rating:      numericToFloat(row.TechnicianRating),
			RatingCount: row.TechnicianRatingCount,
		}
	}
	return detail, nil
}

// joinAddress renders the one-line address the tracking screen shows. Empty parts are dropped so
// an address with no second line does not render a dangling comma.
func joinAddress(parts ...string) string {
	joined := ""
	for _, part := range parts {
		if part == "" {
			continue
		}
		if joined != "" {
			joined += ", "
		}
		joined += part
	}
	return joined
}

func numericToFloat(numeric pgtype.Numeric) float64 {
	value, err := numeric.Float64Value()
	if err != nil || !value.Valid {
		return 0
	}
	return value.Float64
}
