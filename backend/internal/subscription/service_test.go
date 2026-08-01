package subscription_test

import (
	"context"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/kokkondaBhanuteja/sethu-care/internal/storage"
	"github.com/kokkondaBhanuteja/sethu-care/internal/storage/storagetest"
	"github.com/kokkondaBhanuteja/sethu-care/internal/subscription"
)

const migrationsDir = "../../db/migrations"

// seedCustomer inserts a bare CUSTOMER user row — the only foreign key a subscription needs.
func seedCustomer(t *testing.T, pool *pgxpool.Pool) uuid.UUID {
	t.Helper()
	customerID := uuid.New()
	exec(t, pool, "INSERT INTO users (id, phone, name, role) VALUES ($1, $2, 'Customer', 'CUSTOMER')",
		customerID, "+9190"+customerID.String()[:8])
	return customerID
}

// seedPlan inserts a plan and returns its id.
func seedPlan(t *testing.T, pool *pgxpool.Pool, name string, discountBps int32) uuid.UUID {
	t.Helper()
	planID := uuid.New()
	exec(t, pool, "INSERT INTO subscription_plans (id, name, discount_bps, duration_days) VALUES ($1, $2, $3, 365)",
		planID, name, discountBps)
	return planID
}

// seedGrant writes a customer_subscriptions row directly — this task builds no Grant method
// (that is the admin task's job), so every fixture here seeds by SQL, matching the convention
// httpapi's own testEnv fixtures already follow.
func seedGrant(t *testing.T, pool *pgxpool.Pool, customerID, planID uuid.UUID, discountBps int32, endsAt time.Time, status subscription.Status) uuid.UUID {
	t.Helper()
	subscriptionID := uuid.New()
	exec(t, pool, `INSERT INTO customer_subscriptions (id, customer_id, plan_id, discount_bps, starts_at, ends_at, status)
		VALUES ($1, $2, $3, $4, now() - interval '1 hour', $5, $6)`,
		subscriptionID, customerID, planID, discountBps, endsAt, string(status))
	return subscriptionID
}

func exec(t *testing.T, pool *pgxpool.Pool, sql string, args ...any) {
	t.Helper()
	if _, err := pool.Exec(context.Background(), sql, args...); err != nil {
		t.Fatalf("seed exec failed: %v\n  sql: %s", err, sql)
	}
}

// --- ResolveDiscountBps (internal/booking's DiscountResolver question) -----

// No subscription at all: 0, nil. This is the "feature genuinely does not exist for this
// customer" answer, indistinguishable from a nil resolver — see internal/booking's own tests
// for the other half of that guarantee.
//
// Would FAIL against pre-feature code (the package/method do not exist at all).
func TestResolveDiscountBpsNoSubscriptionIsZero(t *testing.T) {
	pool := storagetest.NewPool(t, migrationsDir)
	svc := subscription.NewService(pool)
	customerID := seedCustomer(t, pool)

	bps, err := svc.ResolveDiscountBps(context.Background(), customerID, time.Now())
	if err != nil {
		t.Fatalf("ResolveDiscountBps: %v", err)
	}
	if bps != 0 {
		t.Errorf("bps = %d, want 0 for a customer with no subscription", bps)
	}
}

// An active, unexpired subscription returns its SNAPSHOTTED discount_bps.
//
// Would FAIL against an implementation that returned the plan's live discount_bps instead of
// the customer_subscriptions snapshot — undetectable here alone, but the httpapi-level
// TestSubscriptionSnapshotSurvivesAPlanRateChange specifically distinguishes the two.
func TestResolveDiscountBpsActiveSubscriptionReturnsSnapshot(t *testing.T) {
	pool := storagetest.NewPool(t, migrationsDir)
	svc := subscription.NewService(pool)
	customerID := seedCustomer(t, pool)
	planID := seedPlan(t, pool, "Hostel Partner", 1000)
	seedGrant(t, pool, customerID, planID, 1000, time.Now().Add(30*24*time.Hour), subscription.StatusActive)

	bps, err := svc.ResolveDiscountBps(context.Background(), customerID, time.Now())
	if err != nil {
		t.Fatalf("ResolveDiscountBps: %v", err)
	}
	if bps != 1000 {
		t.Errorf("bps = %d, want 1000", bps)
	}
}

// A subscription past its IST-date expiry answers 0, not an error — "a booking after ends_at is
// full price, not an error".
//
// Would FAIL against an implementation with no expiry check at all (it would wrongly return the
// snapshot) or one that errored on an expired row instead of quietly returning 0.
func TestResolveDiscountBpsExpiredIsZero(t *testing.T) {
	pool := storagetest.NewPool(t, migrationsDir)
	svc := subscription.NewService(pool)
	customerID := seedCustomer(t, pool)
	planID := seedPlan(t, pool, "Hostel Partner", 1000)
	seedGrant(t, pool, customerID, planID, 1000, time.Now().AddDate(0, 0, -2), subscription.StatusActive)

	bps, err := svc.ResolveDiscountBps(context.Background(), customerID, time.Now())
	if err != nil {
		t.Fatalf("ResolveDiscountBps: %v", err)
	}
	if bps != 0 {
		t.Errorf("bps = %d, want 0 for an expired subscription", bps)
	}
}

// A subscription still within its ends_at date, but on the IST calendar day it expires, is still
// active until the end of that day — expiry is by IST DATE, not by any earlier instant on the
// same day. This is the boundary that would catch an implementation comparing exact instants.
//
// Would FAIL against a naive `now.After(ends_at)` comparison instead of an IST-calendar-date one:
// ends_at is deliberately set to the START of today (a time that has already passed), and a
// naive comparison would treat that as already expired.
func TestResolveDiscountBpsActiveThroughEndOfItsISTExpiryDate(t *testing.T) {
	pool := storagetest.NewPool(t, migrationsDir)
	svc := subscription.NewService(pool)
	customerID := seedCustomer(t, pool)
	planID := seedPlan(t, pool, "Hostel Partner", 1000)
	// ends_at is a few minutes into TODAY (IST) — already in the past by clock time, but still
	// today's date.
	seedGrant(t, pool, customerID, planID, 1000, time.Now().Add(-2*time.Minute), subscription.StatusActive)

	bps, err := svc.ResolveDiscountBps(context.Background(), customerID, time.Now())
	if err != nil {
		t.Fatalf("ResolveDiscountBps: %v", err)
	}
	if bps != 1000 {
		t.Errorf("bps = %d, want 1000 — still within ends_at's IST calendar date", bps)
	}
}

// A REVOKED subscription answers 0 even before its ends_at date — revocation is independent of
// (and can pre-empt) date-based expiry.
//
// Would FAIL against an implementation that only checked ends_at and ignored status entirely.
func TestResolveDiscountBpsRevokedIsZero(t *testing.T) {
	pool := storagetest.NewPool(t, migrationsDir)
	svc := subscription.NewService(pool)
	customerID := seedCustomer(t, pool)
	planID := seedPlan(t, pool, "Hostel Partner", 1000)
	seedGrant(t, pool, customerID, planID, 1000, time.Now().Add(30*24*time.Hour), subscription.StatusRevoked)

	bps, err := svc.ResolveDiscountBps(context.Background(), customerID, time.Now())
	if err != nil {
		t.Fatalf("ResolveDiscountBps: %v", err)
	}
	if bps != 0 {
		t.Errorf("bps = %d, want 0 for a REVOKED subscription", bps)
	}
}

// --- MySubscription (the Account-screen read) -------------------------------

// No subscription: (nil, nil) — a well-defined empty answer, not an error.
func TestMySubscriptionNoneReturnsNil(t *testing.T) {
	pool := storagetest.NewPool(t, migrationsDir)
	svc := subscription.NewService(pool)
	customerID := seedCustomer(t, pool)

	membership, err := svc.MySubscription(context.Background(), customerID)
	if err != nil {
		t.Fatalf("MySubscription: %v", err)
	}
	if membership != nil {
		t.Errorf("membership = %+v, want nil", membership)
	}
}

// An active membership carries the plan name, the snapshot discount, and ends_at.
func TestMySubscriptionActiveReturnsMembership(t *testing.T) {
	pool := storagetest.NewPool(t, migrationsDir)
	svc := subscription.NewService(pool)
	customerID := seedCustomer(t, pool)
	planID := seedPlan(t, pool, "Hostel Partner", 1500)
	endsAt := time.Now().Add(60 * 24 * time.Hour)
	seedGrant(t, pool, customerID, planID, 1500, endsAt, subscription.StatusActive)

	membership, err := svc.MySubscription(context.Background(), customerID)
	if err != nil {
		t.Fatalf("MySubscription: %v", err)
	}
	if membership == nil {
		t.Fatal("membership = nil, want a populated Membership")
	}
	if membership.PlanName != "Hostel Partner" {
		t.Errorf("PlanName = %q, want %q", membership.PlanName, "Hostel Partner")
	}
	if membership.DiscountBps != 1500 {
		t.Errorf("DiscountBps = %d, want 1500", membership.DiscountBps)
	}
	if membership.EndsAt.Sub(endsAt).Abs() > time.Second {
		t.Errorf("EndsAt = %s, want approximately %s (round-tripped through Postgres)", membership.EndsAt, endsAt)
	}
}

// An expired subscription reads EXACTLY like no subscription — "a lapsed member is not an error
// state... the Account screen states what is true and nothing more".
func TestMySubscriptionExpiredReturnsNil(t *testing.T) {
	pool := storagetest.NewPool(t, migrationsDir)
	svc := subscription.NewService(pool)
	customerID := seedCustomer(t, pool)
	planID := seedPlan(t, pool, "Hostel Partner", 1000)
	seedGrant(t, pool, customerID, planID, 1000, time.Now().AddDate(0, 0, -2), subscription.StatusActive)

	membership, err := svc.MySubscription(context.Background(), customerID)
	if err != nil {
		t.Fatalf("MySubscription: %v", err)
	}
	if membership != nil {
		t.Errorf("membership = %+v, want nil for an expired subscription", membership)
	}
}

// --- the partial unique index -----------------------------------------------

// The database, not application code, is what stops a customer from holding two ACTIVE
// subscriptions at once — customer_subscriptions_one_active_idx. Inserting a second ACTIVE row
// for the same customer must fail with a unique violation.
//
// Would FAIL if the migration's WHERE status = 'ACTIVE' partial index were ever dropped, made
// non-unique, or scoped incorrectly (e.g. keyed on (customer_id, plan_id) instead of customer_id
// alone, which would wrongly allow two ACTIVE rows on two different plans).
func TestPartialUniqueIndexRejectsASecondActiveSubscription(t *testing.T) {
	pool := storagetest.NewPool(t, migrationsDir)
	customerID := seedCustomer(t, pool)
	planA := seedPlan(t, pool, "Hostel Partner", 1000)
	planB := seedPlan(t, pool, "PG Partner", 2000)

	seedGrant(t, pool, customerID, planA, 1000, time.Now().Add(30*24*time.Hour), subscription.StatusActive)

	_, err := pool.Exec(context.Background(), `INSERT INTO customer_subscriptions
		(customer_id, plan_id, discount_bps, starts_at, ends_at, status)
		VALUES ($1, $2, 2000, now(), $3, 'ACTIVE')`,
		customerID, planB, time.Now().Add(30*24*time.Hour))
	if !storage.IsSQLState(err, storage.SQLStateUniqueViolation) {
		t.Fatalf("second ACTIVE insert error = %v, want a %s unique violation", err, storage.SQLStateUniqueViolation)
	}

	// A second REVOKED row for the same customer, though, is perfectly fine — only ACTIVE rows
	// are mutually exclusive.
	_, err = pool.Exec(context.Background(), `INSERT INTO customer_subscriptions
		(customer_id, plan_id, discount_bps, starts_at, ends_at, status)
		VALUES ($1, $2, 2000, now(), $3, 'REVOKED')`,
		customerID, planB, time.Now().Add(30*24*time.Hour))
	if err != nil {
		t.Errorf("inserting a REVOKED row alongside an ACTIVE one should succeed, got: %v", err)
	}
}
