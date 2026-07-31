package identity

import (
	"context"
	"crypto/rand"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
	"golang.org/x/crypto/bcrypt"

	"github.com/kokkondaBhanuteja/sethu-care/internal/storage"
	"github.com/kokkondaBhanuteja/sethu-care/internal/storage/sqlcgen"
)

// OTP tuning. These are the security envelope: how long a code lives, how many guesses it
// gets, and how often a phone may ask for a new one.
const (
	otpTTL         = 5 * time.Minute
	otpMaxAttempts = 5
	otpResendGuard = 30 // seconds; a second request inside this window is refused
	otpDigits      = 6
)

var (
	// ErrOtpRateLimited — asked for a new code too soon. A 429.
	ErrOtpRateLimited = errors.New("identity: otp requested too recently; wait before retrying")
	// ErrOtpInvalid — no live challenge, wrong code, or expired. Deliberately one error for
	// all three, so a caller cannot tell a wrong code from an unknown phone.
	ErrOtpInvalid = errors.New("identity: invalid or expired code")
	// ErrOtpTooManyAttempts — the code was guessed at too many times and is now burned.
	ErrOtpTooManyAttempts = errors.New("identity: too many attempts; request a new code")
	// ErrUserNotFound — no user with that id. A 404 for a lookup, a 401 for a session refresh
	// (the token names somebody who no longer exists).
	ErrUserNotFound = errors.New("identity: user not found")
	// ErrAccountDeactivated — the user exists but is_active is false. A 401 on refresh: they
	// must not keep renewing authority after being switched off.
	ErrAccountDeactivated = errors.New("identity: account is deactivated")
)

// User is a person who can authenticate. The public shape of the identity aggregate.
type User struct {
	ID    uuid.UUID
	Phone string
	Name  string
	Role  Role
}

// Service owns users and the OTP challenges that authenticate them.
type Service struct {
	pool      *pgxpool.Pool
	demoPhone string // App Review bypass; empty = disabled
	demoCode  string
}

// Option configures the Service at construction.
type Option func(*Service)

// WithDemoAccount enables a FIXED bypass code for ONE reserved phone number. App Store review
// cannot receive a real SMS OTP (Guideline 2.1a), so the reviewer logs in with this number and a
// static code. The reserved phone should be pre-provisioned with the role under review (a
// technician for the provider app). Never set this for a real user's number.
func WithDemoAccount(phone, code string) Option {
	return func(service *Service) {
		service.demoPhone = phone
		service.demoCode = code
	}
}

func NewService(pool *pgxpool.Pool, opts ...Option) *Service {
	service := &Service{pool: pool}
	for _, opt := range opts {
		opt(service)
	}
	return service
}

// isDemo reports whether this phone is the reserved App-Review bypass number.
func (service *Service) isDemo(phone string) bool {
	return service.demoPhone != "" && phone == service.demoPhone
}

// IsDemoPhone exposes isDemo to the transport layer, so the login handler can skip sending a real
// SMS to the reserved review number (which cannot receive one — that is why the bypass exists).
func (service *Service) IsDemoPhone(phone string) bool {
	return service.isDemo(phone)
}

// RequestOTP issues a login code for a phone and returns the PLAINTEXT code.
//
// The plaintext is returned to the CALLER (the service), never stored — only its bcrypt hash
// goes to the database. In dev the HTTP layer logs it; in production it is sent by SMS and
// never appears in a response or a log. This split is why the code lives in a return value
// and not in the struct.
func (service *Service) RequestOTP(ctx context.Context, phone string) (string, error) {
	// The reserved review number never issues a real code — the reviewer already knows the
	// fixed bypass code. No DB write, no rate limit.
	if service.isDemo(phone) {
		return service.demoCode, nil
	}

	queries := sqlcgen.New(service.pool)

	recent, err := queries.CountRecentOtpChallenges(ctx, sqlcgen.CountRecentOtpChallengesParams{
		Phone:         phone,
		Purpose:       "LOGIN",
		WithinSeconds: otpResendGuard,
	})
	if err != nil {
		return "", fmt.Errorf("checking recent otps: %w", err)
	}
	if recent > 0 {
		return "", ErrOtpRateLimited
	}

	code, err := randomCode(otpDigits)
	if err != nil {
		return "", err
	}

	// bcrypt, never plaintext (PLAN-P0 Task 6). A database dump is then not a list of live
	// login codes.
	hash, err := bcrypt.GenerateFromPassword([]byte(code), bcrypt.DefaultCost)
	if err != nil {
		return "", fmt.Errorf("hashing otp: %w", err)
	}

	if _, err := queries.InsertOtpChallenge(ctx, sqlcgen.InsertOtpChallengeParams{
		Purpose:     "LOGIN",
		Phone:       phone,
		CodeHash:    string(hash),
		ExpiresAt:   pgTimestamp(time.Now().Add(otpTTL)),
		MaxAttempts: otpMaxAttempts,
	}); err != nil {
		return "", fmt.Errorf("storing otp: %w", err)
	}

	return code, nil
}

// VerifyOTP checks a code and, on success, returns the user.
//
// The audience decides whether an unknown phone becomes an account. CUSTOMER is find-or-create;
// TECHNICIAN is find-only, because technicians are provisioned when their application is approved
// and a self-registered one would be an empty account with no skills, zone or documents.
func (service *Service) VerifyOTP(ctx context.Context, phone, code string, audience Audience) (User, error) {
	queries := sqlcgen.New(service.pool)

	// App Review bypass: the reserved number accepts only the fixed code.
	if service.isDemo(phone) {
		if code != service.demoCode {
			return User{}, ErrOtpInvalid
		}
		return service.resolveUser(ctx, queries, phone, audience)
	}

	challenge, err := queries.GetLiveOtpChallenge(ctx, sqlcgen.GetLiveOtpChallengeParams{
		Phone:   phone,
		Purpose: "LOGIN",
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return User{}, ErrOtpInvalid // no live challenge — expired or never issued
	}
	if err != nil {
		return User{}, fmt.Errorf("reading otp: %w", err)
	}

	if challenge.Attempts >= challenge.MaxAttempts {
		// Burn it so it cannot be hammered further, then refuse.
		if err := queries.ConsumeOtpChallenge(ctx, challenge.ID); err != nil {
			return User{}, fmt.Errorf("consuming exhausted otp: %w", err)
		}
		return User{}, ErrOtpTooManyAttempts
	}

	if bcrypt.CompareHashAndPassword([]byte(challenge.CodeHash), []byte(code)) != nil {
		// Wrong code: count the attempt (so the cap means something) and refuse.
		if err := queries.IncrementOtpAttempts(ctx, challenge.ID); err != nil {
			return User{}, fmt.Errorf("recording failed attempt: %w", err)
		}
		return User{}, ErrOtpInvalid
	}

	// Correct. Consume the challenge so the same code can never be replayed.
	if err := queries.ConsumeOtpChallenge(ctx, challenge.ID); err != nil {
		return User{}, fmt.Errorf("consuming otp: %w", err)
	}

	return service.resolveUser(ctx, queries, phone, audience)
}

// resolveUser applies the audience rule. The demo path routes through here too: gating only the
// ordinary path would leave account creation open through a second door.
func (service *Service) resolveUser(ctx context.Context, queries *sqlcgen.Queries, phone string, audience Audience) (User, error) {
	if audience == AudienceTechnician {
		return service.findTechnician(ctx, queries, phone)
	}
	return service.findOrCreateCustomer(ctx, queries, phone)
}

// findTechnician resolves an EXISTING technician and writes nothing.
//
// Every refusal is ErrOtpInvalid — identical to a wrong code or an expired one. A distinct
// "not a technician" error would turn this endpoint into an oracle for which numbers are staff.
func (service *Service) findTechnician(ctx context.Context, queries *sqlcgen.Queries, phone string) (User, error) {
	row, err := queries.GetUserByPhone(ctx, phone)
	if errors.Is(err, pgx.ErrNoRows) {
		return User{}, ErrOtpInvalid
	}
	if err != nil {
		return User{}, fmt.Errorf("reading user: %w", err)
	}
	if !row.IsActive {
		return User{}, ErrOtpInvalid
	}
	role, err := ParseRole(row.Role)
	if err != nil {
		return User{}, err
	}
	if role != RoleTechnician {
		return User{}, ErrOtpInvalid
	}
	return User{ID: row.ID, Phone: row.Phone, Role: role, Name: row.Name}, nil
}

// UserByID reads a user by id, for re-establishing a session from a token that already
// authenticated.
//
// It re-reads ROLE and IS_ACTIVE rather than trusting what the presented token claims, which is
// the entire point: a refresh that simply re-signed the old claims would let a user demoted or
// switched off since login keep renewing their previous authority indefinitely, one refresh at a
// time, without ever logging in again.
//
// The login path checks is_active too (findOrCreateCustomer), so the deactivation gate is closed at
// both doors: a switched-off user can neither refresh nor log back in.
func (service *Service) UserByID(ctx context.Context, userID uuid.UUID) (User, error) {
	row, err := sqlcgen.New(service.pool).GetUserByID(ctx, userID)
	if errors.Is(err, pgx.ErrNoRows) {
		return User{}, ErrUserNotFound
	}
	if err != nil {
		return User{}, fmt.Errorf("reading user: %w", err)
	}
	if !row.IsActive {
		return User{}, ErrAccountDeactivated
	}
	role, err := ParseRole(row.Role)
	if err != nil {
		return User{}, err
	}
	return User{ID: row.ID, Phone: row.Phone, Name: row.Name, Role: role}, nil
}

func (service *Service) findOrCreateCustomer(ctx context.Context, queries *sqlcgen.Queries, phone string) (User, error) {
	existing, err := queries.GetUserByPhone(ctx, phone)
	switch {
	case err == nil:
		// A DEACTIVATED account must not be able to log back in. Without this, switching a user off
		// only stopped them refreshing (UserByID) while a fresh OTP still minted them a full session —
		// so the deactivation gate leaked at the one door people actually use.
		//
		// Deliberately the same error a bad code produces: telling an unauthenticated caller that this
		// number exists but is disabled confirms the account to whoever is holding the phone.
		if !existing.IsActive {
			return User{}, ErrOtpInvalid
		}
		role, perr := ParseRole(existing.Role)
		if perr != nil {
			return User{}, perr
		}
		return User{ID: existing.ID, Phone: existing.Phone, Name: existing.Name, Role: role}, nil

	case errors.Is(err, pgx.ErrNoRows):
		created, cerr := queries.CreateUser(ctx, sqlcgen.CreateUserParams{
			Phone: phone,
			Name:  "", // set later via profile; the column allows empty, not null
			Role:  string(RoleCustomer),
		})
		if cerr != nil {
			return User{}, fmt.Errorf("creating customer: %w", cerr)
		}
		return User{ID: created.ID, Phone: created.Phone, Name: created.Name, Role: RoleCustomer}, nil

	default:
		return User{}, fmt.Errorf("looking up user: %w", err)
	}
}

// DeleteAccount deletes the caller's account (App Store Guideline 5.1.1(v)). Because the
// append-only ledger and booking_events reference the user, this ANONYMISES in place rather than
// hard-deleting: it scrubs the PII (name, phone) and marks the account deleted. The scrubbed phone
// stays unique and frees the real number for re-registration; the person can no longer log in to
// the old account. Idempotent — an already-deleted account is a no-op.
func (service *Service) DeleteAccount(ctx context.Context, userID uuid.UUID) error {
	scrubbedPhone := "deleted:" + userID.String()
	if err := sqlcgen.New(service.pool).ScrubUser(ctx, sqlcgen.ScrubUserParams{
		ID:            userID,
		ScrubbedPhone: scrubbedPhone,
	}); err != nil {
		return fmt.Errorf("deleting account: %w", err)
	}
	return nil
}

// RecomputeTechnicianRating recomputes a technician's rating as the average of their reviews.
// It is the review.submitted consumer, and idempotent: recomputing from the same reviews
// yields the same average, so an at-least-once redelivery is harmless.
func (service *Service) RecomputeTechnicianRating(ctx context.Context, technicianID uuid.UUID) error {
	if err := sqlcgen.New(service.pool).RecomputeTechnicianRating(ctx, technicianID); err != nil {
		return fmt.Errorf("recomputing technician rating: %w", err)
	}
	return nil
}

// SetAvailability toggles a technician's online status — the provider app's online/offline switch.
// Scoped to the technician's own row (the caller's id), so one technician cannot flip another's.
func (service *Service) SetAvailability(ctx context.Context, technicianID uuid.UUID, online bool) error {
	return service.SetAvailabilityIn(ctx, service.pool, technicianID, online)
}

// SetAvailabilityIn is SetAvailability against a caller-supplied executor, so an admin
// action (providerops force-offline) can flip availability INSIDE its own transaction —
// atomically with the audit entry that records why — while identity remains the only
// writer of the technicians table.
func (service *Service) SetAvailabilityIn(ctx context.Context, executor sqlcgen.DBTX, technicianID uuid.UUID, online bool) error {
	if err := sqlcgen.New(executor).SetTechnicianAvailability(ctx, sqlcgen.SetTechnicianAvailabilityParams{
		IsOnline: online,
		UserID:   technicianID,
	}); err != nil {
		return fmt.Errorf("setting availability: %w", err)
	}
	return nil
}

// ErrPhoneAlreadyRegistered — provisioning a technician for a phone that already has an
// account. The applicant must resolve the existing identity first; auto-merging roles here
// would silently repurpose someone's customer account.
var ErrPhoneAlreadyRegistered = errors.New("identity: phone already registered to an existing account")

// ProvisionTechnician creates a TECHNICIAN identity — the users row and its technicians
// workforce row — inside the caller's transaction, so an application approval and the
// identity it creates commit atomically. The new technician starts offline; they go online
// through the provider app like anyone else, and can authenticate immediately via OTP.
func (service *Service) ProvisionTechnician(ctx context.Context, executor sqlcgen.DBTX, name, phone, city string) (uuid.UUID, error) {
	queries := sqlcgen.New(executor)
	created, err := queries.CreateUser(ctx, sqlcgen.CreateUserParams{
		Phone: phone,
		Name:  name,
		Role:  string(RoleTechnician),
	})
	if storage.IsSQLState(err, storage.SQLStateUniqueViolation) {
		return uuid.Nil, ErrPhoneAlreadyRegistered
	}
	if err != nil {
		return uuid.Nil, fmt.Errorf("creating technician user: %w", err)
	}
	if err := queries.InsertTechnician(ctx, sqlcgen.InsertTechnicianParams{
		UserID: created.ID,
		City:   city,
	}); err != nil {
		return uuid.Nil, fmt.Errorf("creating technician record: %w", err)
	}
	return created.ID, nil
}

// TechnicianLocation is a technician's last-known position. Found is false when they have not shared
// a location yet (nothing to show on the map).
type TechnicianLocation struct {
	Lat   float64
	Lng   float64
	At    time.Time
	Found bool
}

// UpdateTechnicianLocation records a technician's live location ping (sent while travelling).
func (service *Service) UpdateTechnicianLocation(ctx context.Context, technicianID uuid.UUID, lat, lng float64) error {
	if err := sqlcgen.New(service.pool).UpdateTechnicianLocation(ctx, sqlcgen.UpdateTechnicianLocationParams{
		Lat:    &lat,
		Lng:    &lng,
		UserID: technicianID,
	}); err != nil {
		return fmt.Errorf("updating location: %w", err)
	}
	return nil
}

// TechnicianLocationForBooking returns the assigned technician's last-known location for a booking,
// for the customer's live map. Found is false when the booking has no technician yet, or the
// technician has not shared a location.
func (service *Service) TechnicianLocationForBooking(ctx context.Context, bookingID uuid.UUID) (TechnicianLocation, error) {
	row, err := sqlcgen.New(service.pool).GetTechnicianLocationForBooking(ctx, bookingID)
	if errors.Is(err, pgx.ErrNoRows) {
		return TechnicianLocation{}, nil
	}
	if err != nil {
		return TechnicianLocation{}, fmt.Errorf("reading technician location: %w", err)
	}
	if row.LastLat == nil || row.LastLng == nil {
		return TechnicianLocation{}, nil
	}
	location := TechnicianLocation{Lat: *row.LastLat, Lng: *row.LastLng, Found: true}
	if row.LastLocationAt.Valid {
		location.At = row.LastLocationAt.Time
	}
	return location, nil
}

// randomCode returns a numeric code of the given length using crypto/rand — NOT math/rand,
// whose output is predictable and would make codes guessable.
func randomCode(length int) (string, error) {
	const digits = "0123456789"
	buf := make([]byte, length)
	if _, err := rand.Read(buf); err != nil {
		return "", fmt.Errorf("generating otp: %w", err)
	}
	for index := range buf {
		buf[index] = digits[int(buf[index])%len(digits)]
	}
	return string(buf), nil
}

func pgTimestamp(at time.Time) pgtype.Timestamptz {
	return pgtype.Timestamptz{Time: at, Valid: true}
}
