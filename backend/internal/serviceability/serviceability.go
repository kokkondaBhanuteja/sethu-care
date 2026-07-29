// Package serviceability answers where SETHU-CARE will accept a booking.
//
// It exists so the customer app can ask BEFORE the booking is placed. The authoritative gate is
// in booking.Create, which refuses an address we do not cover; this package is the read that lets
// the address screen say so first, while the customer can still do something about it.
package serviceability

import (
	"context"
	"fmt"
	"regexp"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/kokkondaBhanuteja/sethu-care/internal/storage/sqlcgen"
)

// pincodePattern mirrors the CHECK on addresses.pincode and service_areas.pincode. Validating
// here keeps a malformed lookup out of the database and lets the endpoint answer 400 rather than
// reporting a nonsense pincode as simply unserved.
var pincodePattern = regexp.MustCompile(`^[1-9][0-9]{5}$`)

// ErrInvalidPincode means the value is not a six-digit Indian pincode.
var ErrInvalidPincode = fmt.Errorf("serviceability: pincode must be six digits and not start with zero")

// Area is the answer for one pincode.
type Area struct {
	Pincode string
	// Serviceable is the only field the funnel should branch on.
	Serviceable bool
	// City is the canonical name for the area, or "" when we do not know it — which includes
	// the case where the table is unconfigured and everything is serviceable by default. Treat
	// it as a display nicety, never as a second serviceability signal.
	City string
}

// Service reads the service-area roster. It owns service_areas.
type Service struct {
	pool *pgxpool.Pool
}

func NewService(pool *pgxpool.Pool) *Service {
	return &Service{pool: pool}
}

// ForPincode reports whether we accept bookings at a pincode.
//
// An unconfigured table answers "yes" to everything by design — see 00025_service_areas.sql. That
// makes this endpoint safe to ship before the roster is seeded: it degrades to the behaviour the
// product had before it existed rather than telling every customer they are out of area.
func (service *Service) ForPincode(ctx context.Context, pincode string) (Area, error) {
	if !pincodePattern.MatchString(pincode) {
		return Area{}, ErrInvalidPincode
	}
	row, err := sqlcgen.New(service.pool).LookupServiceArea(ctx, pincode)
	if err != nil {
		return Area{}, fmt.Errorf("looking up service area: %w", err)
	}
	return Area{Pincode: pincode, Serviceable: row.Serviceable, City: row.City}, nil
}
