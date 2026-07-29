package customerops

// The profile read model (admin spec §6.24): everything a support conversation needs about one
// customer, in one place — who they are, how they have behaved, what they have booked, where they
// live. Unlike the lookup list, the profile carries the REAL phone number: the operator has
// deliberately opened one record, and the header reveals the number on a further deliberate tap.

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/kokkondaBhanuteja/sethu-care/internal/money"
	"github.com/kokkondaBhanuteja/sethu-care/internal/storage/sqlcgen"
)

// RecentBookingLimit is how much history the profile carries. The full list is a click away in
// Bookings, filtered to this customer; the profile is for orientation, not archaeology.
const RecentBookingLimit int32 = 10

// Stats is the lifetime block on the profile.
type Stats struct {
	TotalBookings     int32
	CompletedBookings int32
	CancelledBookings int32
	// CancellationRate is 0..1, computed here so the console never divides.
	CancellationRate   float64
	LifetimeValuePaise int64
	RefundsPaise       int64
	// AvgRatingGiven is 0..5 — the mean rating this customer GAVE providers, not one they
	// received. It is the closest thing to "how do they treat our people" that real data supports.
	AvgRatingGiven float64
}

// Address is one saved address.
type Address struct {
	ID    uuid.UUID
	Label string
	Line  string
	Area  string
}

// Booking is one history row — enough to scan and open, not the whole booking. It carries no
// operator reference: that projection belongs to transport, which already owns the one rule the
// whole console reads bookings by, so deriving a second one here could only drift from it.
type Booking struct {
	ID          uuid.UUID
	ServiceName string
	State       string
	SlotAt      *time.Time
	// Amount stays money.Money rather than a bare int64: the sqlc override carries the type across
	// the database boundary, and flattening it here would throw that away at the last step.
	Amount money.Money
}

// Profile is the whole §6.24 record.
type Profile struct {
	ID       uuid.UUID
	Name     string
	Phone    string
	JoinedAt time.Time
	Status   Standing
	// BlockedReasonCode is set only while Status is blocked.
	BlockedReasonCode *BlockReason
	Flags             []Flag
	Stats             Stats
	Address           string
	Addresses         []Address
	RecentBookings    []Booking
	LastBookingAt     *time.Time
	// Version is the optimistic-concurrency token the block echoes back.
	Version int32
}

// Get returns one customer's profile, or ErrCustomerNotFound.
func (service *Service) Get(ctx context.Context, customerID uuid.UUID) (Profile, error) {
	queries := sqlcgen.New(service.pool)

	row, err := queries.AdminGetCustomer(ctx, customerID)
	if errors.Is(err, pgx.ErrNoRows) {
		return Profile{}, ErrCustomerNotFound
	}
	if err != nil {
		return Profile{}, fmt.Errorf("reading customer: %w", err)
	}

	standing, err := ParseStanding(row.Standing)
	if err != nil {
		return Profile{}, err
	}

	profile := Profile{
		ID:       row.ID,
		Name:     row.Name,
		Phone:    row.Phone,
		JoinedAt: row.JoinedAt.Time,
		Status:   standing,
		Address:  row.Address,
		Version:  int32(row.Version),
		Stats: Stats{
			TotalBookings:      row.TotalBookings,
			CompletedBookings:  row.CompletedBookings,
			CancelledBookings:  row.CancelledBookings,
			CancellationRate:   rate(row.CancelledBookings, row.TotalBookings),
			LifetimeValuePaise: row.LifetimeValuePaise,
			RefundsPaise:       row.RefundsPaise,
			AvgRatingGiven:     row.AvgRatingGiven,
		},
		Flags: deriveFlags(standing, row.TotalBookings, row.CancelledBookings,
			row.LifetimeValuePaise, row.RefundsPaise),
	}
	// A reason only makes sense while the block stands; a lifted block leaves the column set but
	// the standing ACTIVE, and reporting the stale reason would read as "still blocked".
	if standing == StandingBlocked && row.ReasonCode != nil {
		reason := BlockReason(*row.ReasonCode)
		profile.BlockedReasonCode = &reason
	}
	if row.LastBookingAt.Valid {
		lastBookingAt := row.LastBookingAt.Time
		profile.LastBookingAt = &lastBookingAt
	}

	addresses, err := queries.AdminCustomerAddresses(ctx, customerID)
	if err != nil {
		return Profile{}, fmt.Errorf("reading customer addresses: %w", err)
	}
	profile.Addresses = make([]Address, 0, len(addresses))
	for _, address := range addresses {
		line := address.Line1
		if address.Line2 != "" {
			line += ", " + address.Line2
		}
		profile.Addresses = append(profile.Addresses, Address{
			ID:    address.ID,
			Label: address.Label,
			Line:  line,
			Area:  address.City,
		})
	}

	bookings, err := queries.AdminCustomerRecentBookings(ctx, sqlcgen.AdminCustomerRecentBookingsParams{
		CustomerID: customerID,
		RowLimit:   RecentBookingLimit,
	})
	if err != nil {
		return Profile{}, fmt.Errorf("reading customer bookings: %w", err)
	}
	profile.RecentBookings = make([]Booking, 0, len(bookings))
	for _, booking := range bookings {
		item := Booking{
			ID:          booking.ID,
			ServiceName: booking.ServiceName,
			State:       booking.State,
			Amount:      booking.AmountPaise,
		}
		if booking.ScheduledFor.Valid {
			slotAt := booking.ScheduledFor.Time
			item.SlotAt = &slotAt
		}
		profile.RecentBookings = append(profile.RecentBookings, item)
	}

	return profile, nil
}

// rate divides safely: a customer with no bookings has a cancellation rate of zero, not NaN.
func rate(part, whole int32) float64 {
	if whole <= 0 {
		return 0
	}
	return float64(part) / float64(whole)
}
