// Package joblink issues and resolves the per-job credential a technician receives by SMS.
//
// Slice 1 has no technician app: dispatch assigns a job and the technician gets a text with a
// link. The token in that URL is the entire authentication, so this package is small on purpose —
// mint, resolve, revoke, and nothing else.
//
// It owns `job_links` and touches no other table. Whether a resolved grant may actually DO
// anything is not decided here: transport turns it into an ordinary technician identity, and the
// booking state machine decides what is legal from there. That is deliberate — it means a link to
// a finished job resolves fine and simply offers no actions, which is what a technician scrolling
// yesterday's messages should see, rather than an error that reads like a broken account.
package joblink

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/kokkondaBhanuteja/sethu-care/internal/storage/sqlcgen"
)

// TokenPrefix tags a job token on the wire.
//
// The alternative — telling a job token from a JWT by whether it contains a dot — happens to work
// today but is an undocumented invariant that breaks silently if the encoding ever changes. An
// explicit tag also makes a bad token obvious in a log instead of merely wrong.
const TokenPrefix = "jt_"

// tokenBytes is the entropy behind the credential. 32 bytes is why the stored hash can be a plain
// SHA-256 rather than bcrypt — see the migration.
const tokenBytes = 32

var (
	// ErrLinkInvalid covers every reason a token cannot be honoured: unknown, malformed, revoked,
	// past its backstop expiry, or belonging to a technician who no longer holds the job.
	//
	// ONE ERROR ON PURPOSE. The caller is unauthenticated by definition, and telling them which
	// check failed would let someone probe for live tokens. Transport maps this to a flat 401.
	ErrLinkInvalid = errors.New("joblink: link is not valid")
	// ErrNoTechnician means the booking has nobody assigned, so there is no link to issue.
	ErrNoTechnician = errors.New("joblink: booking has no assigned technician")
)

// Grant is a resolved link: which job, and who it speaks for.
type Grant struct {
	BookingID    uuid.UUID
	TechnicianID uuid.UUID
}

// Service issues and resolves job links.
type Service struct {
	pool *pgxpool.Pool
	// ttl is the hygiene backstop on a link, not its validity rule. Passed in rather than read
	// from config — this package must not import config.
	ttl time.Duration
}

// NewService builds the service. A non-positive ttl falls back to DefaultTTL.
func NewService(pool *pgxpool.Pool, ttl time.Duration) *Service {
	if ttl <= 0 {
		ttl = DefaultTTL
	}
	return &Service{pool: pool, ttl: ttl}
}

// DefaultTTL is deliberately generous. It is a backstop so rows do not live forever, NOT the rule
// for whether a link works — a job can run for hours through basement dead zones, and a link that
// died on a clock at the moment the technician came back into signal would be the worst possible
// failure.
const DefaultTTL = 7 * 24 * time.Hour

// IssueIfAbsent mints a link for a booking's assigned technician, unless a live one already
// exists for that same technician.
//
// The (token, technicianID, issued, err) shape mirrors verification.IssueOTP so the outbox
// consumer reads the same way: `issued == false` means there was nothing new to send, which is
// what makes at-least-once delivery safe. If a live link exists for a DIFFERENT technician — the
// job was reassigned — the old one is revoked and a new one minted.
func (service *Service) IssueIfAbsent(ctx context.Context, bookingID uuid.UUID) (token string, technicianID uuid.UUID, issued bool, err error) {
	queries := sqlcgen.New(service.pool)

	booking, err := queries.GetBooking(ctx, bookingID)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", uuid.Nil, false, ErrNoTechnician
	}
	if err != nil {
		return "", uuid.Nil, false, fmt.Errorf("reading booking: %w", err)
	}
	if booking.TechnicianID == nil {
		return "", uuid.Nil, false, ErrNoTechnician
	}
	assigned := *booking.TechnicianID

	existing, err := queries.FindLiveJobLinkForBooking(ctx, bookingID)
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		// Nothing live — mint below.
	case err != nil:
		return "", uuid.Nil, false, fmt.Errorf("reading existing link: %w", err)
	case existing.TechnicianID == assigned:
		// A redelivered booking.assigned, or a second call for the same technician. Nothing to do,
		// and crucially nothing to send: a second SMS would read as a second job.
		return "", assigned, false, nil
	default:
		// Reassigned. Revoking is not optional bookkeeping — it also frees the one-live-per-booking
		// index so the new technician's link can be inserted at all.
		if _, revokeErr := queries.RevokeLiveJobLinksForBooking(ctx, bookingID); revokeErr != nil {
			return "", uuid.Nil, false, fmt.Errorf("revoking superseded link: %w", revokeErr)
		}
	}

	token, hash, err := newToken()
	if err != nil {
		return "", uuid.Nil, false, err
	}
	if err := queries.InsertJobLink(ctx, sqlcgen.InsertJobLinkParams{
		BookingID:    bookingID,
		TechnicianID: assigned,
		TokenHash:    hash,
		ExpiresAt:    pgtype.Timestamptz{Time: time.Now().Add(service.ttl), Valid: true},
	}); err != nil {
		return "", uuid.Nil, false, fmt.Errorf("inserting job link: %w", err)
	}
	return token, assigned, true, nil
}

// Resolve turns a token into a grant, or refuses it.
//
// It deliberately does NOT consider the booking's state: a link to a completed job resolves, and
// the state machine then offers no legal action. That is what lets the page render a calm
// read-only summary instead of an error.
func (service *Service) Resolve(ctx context.Context, token string) (Grant, error) {
	hash, ok := hashToken(token)
	if !ok {
		return Grant{}, ErrLinkInvalid
	}

	queries := sqlcgen.New(service.pool)
	row, err := queries.ResolveJobLink(ctx, hash)
	if errors.Is(err, pgx.ErrNoRows) {
		return Grant{}, ErrLinkInvalid
	}
	if err != nil {
		return Grant{}, fmt.Errorf("resolving job link: %w", err)
	}

	if row.RevokedAt.Valid {
		return Grant{}, ErrLinkInvalid
	}
	if row.ExpiresAt.Valid && !row.ExpiresAt.Time.After(time.Now()) {
		return Grant{}, ErrLinkInvalid
	}
	// The reassignment check. If the job has moved to someone else — or been unassigned entirely
	// — this link no longer speaks for it, regardless of what the row says.
	if row.BookingTechnicianID == nil || *row.BookingTechnicianID != row.TechnicianID {
		return Grant{}, ErrLinkInvalid
	}

	//nolint:errcheck // last_used_at is a diagnostic; a failed write must never cost a technician their job page
	_ = queries.TouchJobLink(ctx, hash)

	return Grant{BookingID: row.BookingID, TechnicianID: row.TechnicianID}, nil
}

// RevokeForBooking kills the live link for a booking. Called by the reassignment path.
func (service *Service) RevokeForBooking(ctx context.Context, bookingID uuid.UUID) error {
	if _, err := sqlcgen.New(service.pool).RevokeLiveJobLinksForBooking(ctx, bookingID); err != nil {
		return fmt.Errorf("revoking job links: %w", err)
	}
	return nil
}

// newToken mints a tagged token and the hash to store beside it.
func newToken() (token string, hash []byte, err error) {
	raw := make([]byte, tokenBytes)
	if _, err := rand.Read(raw); err != nil {
		return "", nil, fmt.Errorf("generating job link token: %w", err)
	}
	token = TokenPrefix + base64.RawURLEncoding.EncodeToString(raw)
	digest := sha256.Sum256([]byte(token))
	return token, digest[:], nil
}

// hashToken validates the tag and hashes the token. The tag check is what lets transport tell a
// job token from a JWT without guessing.
func hashToken(token string) ([]byte, bool) {
	if len(token) <= len(TokenPrefix) || token[:len(TokenPrefix)] != TokenPrefix {
		return nil, false
	}
	digest := sha256.Sum256([]byte(token))
	return digest[:], true
}

// IsJobToken reports whether a bearer value is shaped like a job token, so the auth middleware can
// route it without a database read.
func IsJobToken(token string) bool {
	return len(token) > len(TokenPrefix) && token[:len(TokenPrefix)] == TokenPrefix
}
