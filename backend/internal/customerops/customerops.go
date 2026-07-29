// Package customerops is the admin console's demand side: the customer lookup and profile read
// models, and the block write.
//
// It owns customer_admin_states and nothing else. Everything it shows is a cross-module READ
// (users, bookings, ledger_entries, addresses, reviews, services — the same pattern as
// internal/ops), and the one thing it CHANGES lives in its own table. Blocking deliberately does
// not touch `users` (identity's aggregate): a block stops NEW bookings, it does not stop the
// customer signing in to see the jobs they already have.
package customerops

import (
	"errors"
	"fmt"

	"github.com/jackc/pgx/v5/pgxpool"
)

// Service serves the admin console's customer operations.
type Service struct {
	pool *pgxpool.Pool
}

// NewService builds the customer-admin service. It takes no collaborators: every read is SQL over
// tables other modules own, and the only write lands in this package's own table.
func NewService(pool *pgxpool.Pool) *Service {
	return &Service{pool: pool}
}

// ---------------------------------------------------------------------------
// Errors

var (
	// ErrCustomerNotFound — the id is not a (non-deleted) customer. A 404.
	ErrCustomerNotFound = errors.New("customerops: customer not found")
	// ErrInvalidCursor — a pagination cursor this service did not mint. A 400.
	ErrInvalidCursor = errors.New("customerops: invalid pagination cursor")
)

// StaleVersionError is the optimistic-concurrency failure: the submitted version is not the
// record's current one. Transport renders the console's VERSION_CONFLICT body from it.
type StaleVersionError struct {
	CurrentVersion int32
}

func (stale *StaleVersionError) Error() string {
	return fmt.Sprintf("customerops: the record moved since it was read (current version %d)", stale.CurrentVersion)
}

// ---------------------------------------------------------------------------
// Vocabularies
//
// Standing is UPPER_SNAKE per repo convention; BlockReason carries the frozen admin-contract
// codes verbatim (lowercase) so no mapping layer sits between the wire and the column. Both are
// pinned against the DB CHECK constraints by internal/schema/drift_test.go.

// Standing is the admin-imposed customer state held in customer_admin_states.
type Standing string

const (
	// StandingActive is the absence of a block — also what a customer with no row is.
	StandingActive Standing = "ACTIVE"
	// StandingBlocked stops NEW bookings. Active bookings are untouched.
	StandingBlocked Standing = "BLOCKED"
)

// AllStandings is the closed set, for the schema drift test that pins these against the DB CHECK.
func AllStandings() []Standing {
	return []Standing{StandingActive, StandingBlocked}
}

// ParseStanding narrows a stored value, so an unknown string is a loud error rather than a
// silently-active customer.
func ParseStanding(value string) (Standing, error) {
	switch Standing(value) {
	case StandingActive:
		return StandingActive, nil
	case StandingBlocked:
		return StandingBlocked, nil
	default:
		return "", fmt.Errorf("customerops: unknown standing %q", value)
	}
}

// BlockReason is why a block was imposed — the contract's vocabulary, stored verbatim.
type BlockReason string

const (
	BlockReasonAbusiveBehaviour      BlockReason = "abusive_behaviour"
	BlockReasonFraudSuspected        BlockReason = "fraud_suspected"
	BlockReasonPaymentDefault        BlockReason = "payment_default"
	BlockReasonRepeatedCancellations BlockReason = "repeated_cancellations"
	BlockReasonSafetyIncident        BlockReason = "safety_incident"
	BlockReasonOther                 BlockReason = "other"
)

// AllBlockReasons is the closed set, for the schema drift test that pins these against the DB
// CHECK — so a code can never be added to one side alone.
func AllBlockReasons() []BlockReason {
	return []BlockReason{
		BlockReasonAbusiveBehaviour, BlockReasonFraudSuspected, BlockReasonPaymentDefault,
		BlockReasonRepeatedCancellations, BlockReasonSafetyIncident, BlockReasonOther,
	}
}

// Valid reports whether the reason is one the contract and the DB CHECK both accept.
func (reason BlockReason) Valid() bool {
	switch reason {
	case BlockReasonAbusiveBehaviour, BlockReasonFraudSuspected, BlockReasonPaymentDefault,
		BlockReasonRepeatedCancellations, BlockReasonSafetyIncident, BlockReasonOther:
		return true
	default:
		return false
	}
}

// Flag is a standing fact about a customer that should change how a support conversation goes.
// Flags are DERIVED on every read, never stored — a stored flag goes stale the moment the
// customer's next booking lands.
type Flag string

const (
	// FlagBlocked mirrors the standing, so the list can show it without a second field.
	FlagBlocked Flag = "blocked"
	// FlagVip marks lifetime value at or above VipLifetimeValuePaise.
	FlagVip Flag = "vip"
	// FlagHighCancellation marks a cancellation rate above HighCancellationRate, over enough
	// bookings for the rate to mean anything.
	FlagHighCancellation Flag = "high_cancellation"
	// FlagRepeatedRefunds marks more than RepeatedRefundsPaise issued back to this customer.
	FlagRepeatedRefunds Flag = "repeated_refunds"
)

// The thresholds behind the derived flags. They are Go constants rather than configuration
// because no per-tenant config surface exists yet; when one does, these move into it wholesale.
const (
	// VipLifetimeValuePaise — ₹25,000 of revenue.
	VipLifetimeValuePaise int64 = 2_500_000
	// HighCancellationRate — more than a third of this customer's bookings cancelled.
	HighCancellationRate = 0.33
	// MinBookingsForRate — below this a cancellation rate is noise, not a pattern.
	MinBookingsForRate int32 = 3
	// RepeatedRefundsPaise — ₹2,000 of credit issued back.
	RepeatedRefundsPaise int64 = 200_000
)

// The contract also names `multiple_complaints` and `payment_failures`. Neither is derived here
// and neither is ever emitted: complaints have no store at all (support tickets do not exist),
// and payment failures are not retained per customer — the gateway inbox holds events, not a
// per-customer failure count. Emitting a flag the data cannot support would be worse than its
// absence, because an operator would read "no flag" as "no problem".

// deriveFlags turns the profile aggregates into the flags the console shows.
func deriveFlags(standing Standing, totalBookings, cancelledBookings int32, lifetimeValuePaise, refundsPaise int64) []Flag {
	flags := make([]Flag, 0, 4)
	if standing == StandingBlocked {
		flags = append(flags, FlagBlocked)
	}
	if lifetimeValuePaise >= VipLifetimeValuePaise {
		flags = append(flags, FlagVip)
	}
	if totalBookings >= MinBookingsForRate &&
		float64(cancelledBookings)/float64(totalBookings) > HighCancellationRate {
		flags = append(flags, FlagHighCancellation)
	}
	if refundsPaise >= RepeatedRefundsPaise {
		flags = append(flags, FlagRepeatedRefunds)
	}
	return flags
}

// MaskPhone reduces a number to the shape the LOOKUP list is allowed to carry: the country code,
// dots, and the last four digits. The full number lives on the profile alone (admin spec §6.23 /
// §6.24), so masking happens HERE, at the source, and no caller can forget it.
func MaskPhone(phone string) string {
	digits := []rune(phone)
	if len(digits) <= 4 {
		return phone
	}
	prefix := ""
	if len(digits) > 3 && digits[0] == '+' {
		prefix = string(digits[:3])
	}
	return prefix + " •••••" + string(digits[len(digits)-4:])
}
