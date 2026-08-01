// Package subscription owns the quiet subscription: a percentage discount on every booking,
// GRANTED BY OPS rather than bought in the app, surfaced nowhere except the customer's own
// Account screen. See docs/superpowers/specs/2026-08-01-quiet-subscription-design.md for the
// full design and, especially, WHY it stays invisible everywhere else.
//
// This package is a CONSUMER, not a core: it reads booking's customer id at the one instant
// internal/booking's Create asks it to, through a function type booking itself declares
// (booking.DiscountResolver) — never the other way around. depguard's
// cores-must-not-import-consumers enforces that booking can never import this package.
package subscription

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/kokkondaBhanuteja/sethu-care/internal/storage/sqlcgen"
)

// Status is customer_subscriptions.status: an enum-backed TEXT column with a DB CHECK
// (00030_subscriptions.sql), pinned equal to these constants by internal/schema's drift test.
//
// EXPIRY BY ends_at IS DELIBERATELY NOT A STATUS. A subscription that has simply run past its
// date stays ACTIVE in this column — see activeAt in expiry.go — because a lapsed member is
// not an error state and not an admin action; only an explicit revoke ever writes REVOKED.
type Status string

const (
	StatusActive  Status = "ACTIVE"
	StatusRevoked Status = "REVOKED"
)

// AllStatuses is read by internal/schema's drift test (TestEveryEnumColumnMatchesItsGoConstants)
// to assert this list and the DB CHECK constraint on customer_subscriptions.status never
// diverge. Add a status here AND in the migration's CHECK, in the same commit.
func AllStatuses() []Status { return []Status{StatusActive, StatusRevoked} }

// Valid reports whether status is one of the constants above.
func (status Status) Valid() bool {
	switch status {
	case StatusActive, StatusRevoked:
		return true
	}
	return false
}

// Membership is a customer's own subscription exactly as the Account screen shows it: a plan
// name, the discount, and the date it is good through.
//
// Deliberately NOT the full row: granted_by and note are ops bookkeeping — who approved this
// deal and why — and handing them back to the very customer whose deal it is would be an odd
// thing for the app to say out loud. GetMembership (in the follow-on httpapi handler) returns
// nil, not this struct zero-valued, for "no subscription" — see MySubscription.
type Membership struct {
	PlanName    string
	DiscountBps int32
	EndsAt      time.Time
}

// CustomerSubscription is the full row: for this package's own use (activeAt) and for the
// admin grant/revoke endpoints that are a separate task on top of this one.
type CustomerSubscription struct {
	ID          uuid.UUID
	CustomerID  uuid.UUID
	PlanID      uuid.UUID
	PlanName    string
	DiscountBps int32
	StartsAt    time.Time
	EndsAt      time.Time
	// GrantedBy is nil once the granting admin's account has been deleted (ON DELETE SET NULL) —
	// see the migration's column comment. It never means "granted by no one".
	GrantedBy *uuid.UUID
	Note      string
	Status    Status
	Version   int64
}

// Service is the only way to read a customer's subscription. The admin grant/revoke mutations
// (a separate task) will add Grant/Revoke methods here, following reviews.Service's pattern:
// storage.InTx, insert, translate the partial unique index's violation
// (customer_subscriptions_one_active_idx) into a typed error rather than a read-then-write
// check that would race it.
type Service struct {
	pool *pgxpool.Pool
}

func NewService(pool *pgxpool.Pool) *Service {
	return &Service{pool: pool}
}

// ResolveDiscountBps answers internal/booking's DiscountResolver question — "what discount, in
// basis points, does this customer's OWN subscription earn them right now?" — and has EXACTLY
// that function's signature, so it is passed to booking.WithDiscountResolver as a bare method
// value with no adapter type on either side:
//
//	booking.NewService(pool, booking.WithDiscountResolver(subscriptions.ResolveDiscountBps))
//
// A customer with no subscription, one that has been REVOKED, and one that has simply lapsed
// past its IST-date expiry all answer the SAME way: (0, nil). booking.Create must not be able to
// tell "never had one" apart from "used to have one" — a lapsed member is not a special case
// (see the design doc's "Rules that will otherwise be got wrong"), and 0 is indistinguishable
// from "no resolver wired at all", which is the point: the feature is genuinely inert for
// everyone it does not apply to.
func (service *Service) ResolveDiscountBps(ctx context.Context, customerID uuid.UUID, now time.Time) (int32, error) {
	current, err := service.activeSubscription(ctx, customerID)
	if err != nil {
		return 0, err
	}
	if current == nil || !current.activeAt(now) {
		return 0, nil
	}
	return current.DiscountBps, nil
}

// MySubscription is the customer's own read, for GET /me/subscription. A customer with no
// subscription — including one that lapsed by date or was revoked — gets (nil, nil): a
// well-defined EMPTY answer, never an error and never a 404. "I have no subscription" is a
// normal thing for this endpoint to say, exactly like an empty booking history is not a 404 on
// GET /me/bookings.
func (service *Service) MySubscription(ctx context.Context, customerID uuid.UUID) (*Membership, error) {
	current, err := service.activeSubscription(ctx, customerID)
	if err != nil {
		return nil, err
	}
	if current == nil || !current.activeAt(time.Now()) {
		return nil, nil
	}
	return &Membership{
		PlanName:    current.PlanName,
		DiscountBps: current.DiscountBps,
		EndsAt:      current.EndsAt,
	}, nil
}

// activeSubscription reads the one row the partial unique index
// (customer_subscriptions_one_active_idx) guarantees is unique per customer: their current
// status=ACTIVE grant, whether or not it has lapsed by date. nil, nil means the customer has
// never held one, or every grant they ever held has since been explicitly revoked — activeAt is
// what separately decides whether a returned row still discounts anything.
func (service *Service) activeSubscription(ctx context.Context, customerID uuid.UUID) (*CustomerSubscription, error) {
	row, err := sqlcgen.New(service.pool).GetActiveCustomerSubscription(ctx, customerID)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("reading active subscription: %w", err)
	}
	return &CustomerSubscription{
		ID:          row.ID,
		CustomerID:  row.CustomerID,
		PlanID:      row.PlanID,
		PlanName:    row.PlanName,
		DiscountBps: row.DiscountBps,
		StartsAt:    row.StartsAt.Time,
		EndsAt:      row.EndsAt.Time,
		GrantedBy:   row.GrantedBy,
		Note:        row.Note,
		Status:      Status(row.Status),
		Version:     row.Version,
	}, nil
}
