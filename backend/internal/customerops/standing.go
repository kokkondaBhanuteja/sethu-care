package customerops

// The block write. One transaction: existence check, version CAS on customer_admin_states, the
// standing upsert and the audit entry — so the decision and its record commit together or not at
// all.
//
// Blocking stops NEW bookings and nothing else (admin spec §6.24). Active bookings are untouched
// on purpose: a customer whose technician is already on the way must not have that job vanish
// because an operator blocked the account. There is no cascade here for the same reason.

import (
	"context"
	"errors"
	"fmt"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/kokkondaBhanuteja/sethu-care/internal/audit"
	"github.com/kokkondaBhanuteja/sethu-care/internal/storage"
	"github.com/kokkondaBhanuteja/sethu-care/internal/storage/sqlcgen"
)

// BlockInput is one operator decision to stop a customer booking again.
type BlockInput struct {
	CustomerID uuid.UUID
	// ActorID is the admin acting, from the token — never from the request body.
	ActorID uuid.UUID
	Reason  BlockReason
	Note    string
	// ExpectedVersion is the standing version the operator read (0 for a customer never acted on).
	ExpectedVersion int32
}

// BlockResult echoes what took effect.
type BlockResult struct {
	Status  Standing
	Version int32
}

// standingSnapshot is the before/after image an audit entry carries.
type standingSnapshot struct {
	Standing   Standing `json:"standing"`
	ReasonCode *string  `json:"reasonCode,omitempty"`
	Note       string   `json:"note,omitempty"`
}

// Block stops new bookings for a customer.
func (service *Service) Block(ctx context.Context, in BlockInput) (BlockResult, error) {
	if !in.Reason.Valid() {
		return BlockResult{}, fmt.Errorf("customerops: unknown block reason %q", in.Reason)
	}

	var newVersion int32
	err := storage.InTx(ctx, service.pool, func(tx pgx.Tx) error {
		queries := sqlcgen.New(tx)

		before, err := service.standingForUpdate(ctx, queries, in.CustomerID, in.ExpectedVersion)
		if err != nil {
			return err
		}

		reasonCode := string(in.Reason)
		version, err := queries.UpsertCustomerStanding(ctx, sqlcgen.UpsertCustomerStandingParams{
			CustomerID:      in.CustomerID,
			Standing:        string(StandingBlocked),
			ReasonCode:      &reasonCode,
			Note:            in.Note,
			DecidedBy:       &in.ActorID,
			ExpectedVersion: int64(in.ExpectedVersion),
		})
		// Zero rows means the CAS lost: another admin wrote between our read and our write.
		if errors.Is(err, pgx.ErrNoRows) {
			return service.staleStanding(ctx, queries, in.CustomerID)
		}
		if err != nil {
			return fmt.Errorf("writing customer standing: %w", err)
		}
		newVersion = int32(version)

		return audit.Record(ctx, tx, audit.Entry{
			ActorUserID: &in.ActorID,
			Action:      "CUSTOMER_BLOCK",
			EntityType:  "customer",
			EntityID:    in.CustomerID,
			Before:      before,
			After:       standingSnapshot{Standing: StandingBlocked, ReasonCode: &reasonCode, Note: in.Note},
		})
	})
	if err != nil {
		return BlockResult{}, err
	}
	return BlockResult{Status: StandingBlocked, Version: newVersion}, nil
}

// standingForUpdate proves the customer exists and that the operator's version is still current,
// and returns the before-image for the audit entry.
func (service *Service) standingForUpdate(ctx context.Context, queries *sqlcgen.Queries, customerID uuid.UUID, expectedVersion int32) (standingSnapshot, error) {
	exists, err := queries.CustomerExists(ctx, customerID)
	if err != nil {
		return standingSnapshot{}, fmt.Errorf("checking customer: %w", err)
	}
	if !exists {
		return standingSnapshot{}, ErrCustomerNotFound
	}

	before := standingSnapshot{Standing: StandingActive}
	currentVersion := int32(0)
	row, err := queries.GetCustomerStandingVersion(ctx, customerID)
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		// Never acted on: ACTIVE at version 0.
	case err != nil:
		return standingSnapshot{}, fmt.Errorf("reading customer standing: %w", err)
	default:
		standing, parseErr := ParseStanding(row.Standing)
		if parseErr != nil {
			return standingSnapshot{}, parseErr
		}
		before.Standing = standing
		currentVersion = int32(row.Version)
	}
	if currentVersion != expectedVersion {
		return standingSnapshot{}, &StaleVersionError{CurrentVersion: currentVersion}
	}
	return before, nil
}

// staleStanding builds the conflict error with the version that actually won, so the console can
// tell the operator what the record says now rather than only that they lost.
func (service *Service) staleStanding(ctx context.Context, queries *sqlcgen.Queries, customerID uuid.UUID) error {
	current := int32(0)
	if row, err := queries.GetCustomerStandingVersion(ctx, customerID); err == nil {
		current = int32(row.Version)
	}
	return &StaleVersionError{CurrentVersion: current}
}
