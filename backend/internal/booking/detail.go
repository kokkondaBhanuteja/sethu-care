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

	ServiceName string
	Address     string
	QuotedTotal money.Money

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
		ServiceName:      row.ServiceName,
		Address:          joinAddress(row.AddressLine1, row.AddressLine2, row.AddressCity),
		QuotedTotal:      row.QuotedTotalPaise,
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
