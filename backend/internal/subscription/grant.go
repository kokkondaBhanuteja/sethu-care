package subscription

// The admin console's write surface: grant a plan to a customer, and revoke one. Both mirror
// providerops/standing.go's shape exactly — one storage.InTx per write, the acting admin taken
// from the caller (never the request body), and an audit.Record entry that commits atomically
// with the change. See docs/superpowers/specs/2026-08-01-quiet-subscription-design.md and this
// package's own CLAUDE.md for why the feature exists and how it stays inert for everyone it does
// not apply to.

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/kokkondaBhanuteja/sethu-care/internal/audit"
	"github.com/kokkondaBhanuteja/sethu-care/internal/storage"
	"github.com/kokkondaBhanuteja/sethu-care/internal/storage/sqlcgen"
)

// revokeNoteMinLength mirrors providerops.ErrNoteTooShort's floor on a rejection note — a
// revoke ends a negotiated commercial deal and deserves a real reason on the record, not a
// rubber stamp. Shorter than providerops' 20 characters: rejecting an application blocks a
// livelihood decision, while a revoke ends a discount — still substantive, but not the same
// bar.
const revokeNoteMinLength = 10

var (
	// ErrCustomerNotFound — the id is not a (non-deleted) customer. A 404.
	ErrCustomerNotFound = errors.New("subscription: customer not found")
	// ErrPlanNotFound — the plan id does not exist, or is retired (is_active = FALSE) and so
	// cannot be granted going forward. A 404.
	ErrPlanNotFound = errors.New("subscription: plan not found")
	// ErrAlreadyActive is the translated form of customer_subscriptions_one_active_idx's unique
	// violation — an actionable 409 ops can act on, never a bare 500. Deliberately phrased as
	// the instruction, not just the fact: "revoke it first" is what the operator does next.
	ErrAlreadyActive = errors.New("subscription: this customer already has an active plan — revoke it first")
	// ErrNoActiveSubscription — nothing to revoke. A 404.
	ErrNoActiveSubscription = errors.New("subscription: customer has no active subscription to revoke")
	// ErrRevokeNoteRequired — a revoke without a substantive note. A 422. Revoking is destructive
	// to a commercial arrangement; it must not be a stray click with no reason on the record.
	ErrRevokeNoteRequired = fmt.Errorf("subscription: a revoke note of at least %d characters is required", revokeNoteMinLength)
)

// StaleVersionError is the optimistic-concurrency failure on Revoke: the version the console
// read is not the row's current one. Same shape as providerops.StaleVersionError /
// customerops.StaleVersionError — transport renders the console's VERSION_CONFLICT body from it.
type StaleVersionError struct {
	CurrentVersion int64
}

func (stale *StaleVersionError) Error() string {
	return fmt.Sprintf("subscription: the record moved since it was read (current version %d)", stale.CurrentVersion)
}

// Plan is one row of the catalogue ops grants from — the small, curated set from the design doc
// ("so nobody invents thirty-seven discount rates"), never free text per grant.
type Plan struct {
	ID           uuid.UUID
	Name         string
	DiscountBps  int32
	DurationDays int32
}

// ListPlans returns the plans ops can currently grant — a retired plan is excluded, but every
// existing grant against it keeps resolving through its own snapshot regardless.
func (service *Service) ListPlans(ctx context.Context) ([]Plan, error) {
	rows, err := sqlcgen.New(service.pool).ListActiveSubscriptionPlans(ctx)
	if err != nil {
		return nil, fmt.Errorf("listing subscription plans: %w", err)
	}
	plans := make([]Plan, 0, len(rows))
	for _, row := range rows {
		plans = append(plans, Plan{
			ID: row.ID, Name: row.Name, DiscountBps: row.DiscountBps, DurationDays: row.DurationDays,
		})
	}
	return plans, nil
}

// GrantInput is one operator decision to give a customer a plan.
type GrantInput struct {
	CustomerID uuid.UUID
	PlanID     uuid.UUID
	// ActorID is the admin acting, from the token — NEVER from the request body. A forged actor
	// id in the request would make the audit trail worthless (see admin_booking_actions.go's
	// logCallAttempt for the same rule on a different write).
	ActorID uuid.UUID
	// Note is optional context for the grant (e.g. "closing the Sunrise Hostel deal") — unlike
	// Revoke, a grant is additive and reversible by revoking, so a note is not required here.
	Note string
}

// grantSnapshot is the audit entry's after-image for a grant.
type grantSnapshot struct {
	PlanName    string    `json:"planName"`
	DiscountBps int32     `json:"discountBps"`
	EndsAt      time.Time `json:"endsAt"`
	Note        string    `json:"note,omitempty"`
}

// Grant gives a customer a plan: one storage.InTx, so the row and its audit entry commit
// together or not at all. discount_bps and ends_at are snapshotted from the plan AT THIS INSTANT
// — never re-read from subscription_plans afterwards (see this package's CLAUDE.md).
//
// A customer who already holds an ACTIVE subscription gets ErrAlreadyActive, translated from the
// partial unique index's 23505 rather than a read-then-write check that would race it — exactly
// the failure mode the design calls out.
func (service *Service) Grant(ctx context.Context, in GrantInput) (CustomerSubscription, error) {
	var result CustomerSubscription
	err := storage.InTx(ctx, service.pool, func(tx pgx.Tx) error {
		queries := sqlcgen.New(tx)

		exists, err := queries.CustomerExists(ctx, in.CustomerID)
		if err != nil {
			return fmt.Errorf("checking customer: %w", err)
		}
		if !exists {
			return ErrCustomerNotFound
		}

		plan, err := queries.GetSubscriptionPlan(ctx, in.PlanID)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrPlanNotFound
		}
		if err != nil {
			return fmt.Errorf("reading subscription plan: %w", err)
		}
		if !plan.IsActive {
			return ErrPlanNotFound
		}

		endsAt := time.Now().AddDate(0, 0, int(plan.DurationDays))
		row, err := queries.InsertCustomerSubscription(ctx, sqlcgen.InsertCustomerSubscriptionParams{
			CustomerID:  in.CustomerID,
			PlanID:      in.PlanID,
			DiscountBps: plan.DiscountBps,
			EndsAt:      pgtype.Timestamptz{Time: endsAt, Valid: true},
			GrantedBy:   &in.ActorID,
			Note:        in.Note,
		})
		if storage.IsSQLState(err, storage.SQLStateUniqueViolation) {
			return ErrAlreadyActive
		}
		if err != nil {
			return fmt.Errorf("inserting subscription grant: %w", err)
		}

		result = CustomerSubscription{
			ID:          row.ID,
			CustomerID:  in.CustomerID,
			PlanID:      in.PlanID,
			PlanName:    plan.Name,
			DiscountBps: plan.DiscountBps,
			StartsAt:    row.StartsAt.Time,
			EndsAt:      row.EndsAt.Time,
			GrantedBy:   &in.ActorID,
			Note:        in.Note,
			Status:      StatusActive,
			Version:     row.Version,
		}

		return audit.Record(ctx, tx, audit.Entry{
			ActorUserID: &in.ActorID,
			Action:      "SUBSCRIPTION_GRANT",
			EntityType:  "customer",
			EntityID:    in.CustomerID,
			After: grantSnapshot{
				PlanName: plan.Name, DiscountBps: plan.DiscountBps, EndsAt: endsAt, Note: in.Note,
			},
		})
	})
	if err != nil {
		return CustomerSubscription{}, err
	}
	return result, nil
}

// RevokeInput is one operator decision to end a customer's plan early.
type RevokeInput struct {
	CustomerID uuid.UUID
	// ActorID is the admin acting, from the token — NEVER from the request body.
	ActorID uuid.UUID
	// Note is REQUIRED (at least revokeNoteMinLength characters): revoking is destructive to a
	// commercial arrangement, and must be a deliberate, reasoned action, not a stray click.
	Note string
	// ExpectedVersion is the version the operator's console last read — optimistic concurrency,
	// since the record could have moved (or been revoked already) since then.
	ExpectedVersion int64
}

// revokeSnapshot is the audit entry's before/after image for a revoke.
type revokeSnapshot struct {
	PlanName    string    `json:"planName"`
	DiscountBps int32     `json:"discountBps"`
	EndsAt      time.Time `json:"endsAt"`
	Status      string    `json:"status"`
	Note        string    `json:"note,omitempty"`
}

// Revoke ends a customer's active subscription: one storage.InTx, CAS'd on ExpectedVersion, with
// its audit entry committing atomically. The next booking that customer places resolves through
// ResolveDiscountBps exactly as if they never held a plan — a REVOKED row answers (0, nil) just
// like "never had one" (see this package's CLAUDE.md), which is the end-to-end proof this
// actually removes the discount.
func (service *Service) Revoke(ctx context.Context, in RevokeInput) error {
	if len(strings.TrimSpace(in.Note)) < revokeNoteMinLength {
		return ErrRevokeNoteRequired
	}

	return storage.InTx(ctx, service.pool, func(tx pgx.Tx) error {
		queries := sqlcgen.New(tx)

		current, err := queries.GetActiveCustomerSubscription(ctx, in.CustomerID)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNoActiveSubscription
		}
		if err != nil {
			return fmt.Errorf("reading active subscription: %w", err)
		}
		if current.Version != in.ExpectedVersion {
			return &StaleVersionError{CurrentVersion: current.Version}
		}

		_, err = queries.RevokeCustomerSubscription(ctx, sqlcgen.RevokeCustomerSubscriptionParams{
			Note:            in.Note,
			SubscriptionID:  current.ID,
			ExpectedVersion: in.ExpectedVersion,
		})
		if errors.Is(err, pgx.ErrNoRows) {
			// The CAS lost between our read above and this write — another request revoked (or
			// otherwise changed) it first. Re-read to report the version the record actually
			// carries now, exactly like providerops.staleStanding.
			if fresh, freshErr := queries.GetActiveCustomerSubscription(ctx, in.CustomerID); freshErr == nil {
				return &StaleVersionError{CurrentVersion: fresh.Version}
			}
			return &StaleVersionError{CurrentVersion: current.Version}
		}
		if err != nil {
			return fmt.Errorf("revoking subscription: %w", err)
		}

		return audit.Record(ctx, tx, audit.Entry{
			ActorUserID: &in.ActorID,
			Action:      "SUBSCRIPTION_REVOKE",
			EntityType:  "customer",
			EntityID:    in.CustomerID,
			Before: revokeSnapshot{
				PlanName: current.PlanName, DiscountBps: current.DiscountBps,
				EndsAt: current.EndsAt.Time, Status: string(StatusActive),
			},
			After: revokeSnapshot{
				PlanName: current.PlanName, DiscountBps: current.DiscountBps,
				EndsAt: current.EndsAt.Time, Status: string(StatusRevoked), Note: in.Note,
			},
		})
	})
}

// AdminSubscriptionFor is the admin console's own read: the full row (unlike Membership, which
// deliberately withholds granted_by/note from the customer), for the customer profile's
// subscription card. nil, nil means the customer has never held one, or every grant they ever
// held has since been explicitly revoked — exactly activeSubscription's own contract, exposed
// here for the admin task built on top of this package.
func (service *Service) AdminSubscriptionFor(ctx context.Context, customerID uuid.UUID) (*CustomerSubscription, error) {
	return service.activeSubscription(ctx, customerID)
}
