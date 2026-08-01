package booking_test

// Tests for the seam WithDiscountResolver adds to Create — from booking's own side, with a bare
// stub function rather than the real internal/subscription.Service. That is deliberate: it
// proves booking's half of the contract (nil = full price; a wired resolver's answer becomes the
// quoted total; listTotal is always recorded) without this package ever importing subscription,
// which would violate depguard's cores-must-not-import-consumers. The end-to-end proof that
// internal/subscription.Service.ResolveDiscountBps actually satisfies this shape lives in
// internal/httpapi's subscription_test.go, where both are wired together.

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/kokkondaBhanuteja/sethu-care/internal/booking"
	"github.com/kokkondaBhanuteja/sethu-care/internal/storage/storagetest"
)

// discountFixture seeds one customer, one address and one ₹599 variant — the minimum Create
// needs — so each test below is one line of setup and one line of assertion.
type discountFixture struct {
	pool       *pgxpool.Pool
	customerID uuid.UUID
	addressID  uuid.UUID
	variantID  uuid.UUID
}

func newDiscountFixture(t *testing.T) *discountFixture {
	t.Helper()
	pool := storagetest.NewPool(t, migrationsDir)
	fixture := &discountFixture{pool: pool, customerID: uuid.New(), addressID: uuid.New(), variantID: uuid.New()}

	exec(t, pool, "INSERT INTO users (id, phone, name, role) VALUES ($1, $2, 'Customer', 'CUSTOMER')",
		fixture.customerID, "+9190"+fixture.customerID.String()[:8])
	exec(t, pool, `INSERT INTO addresses (id, user_id, line1, city, pincode, geog)
		VALUES ($1, $2, '1 Rd', 'Bengaluru', '560001', ST_MakePoint(77.59,12.97)::geography)`,
		fixture.addressID, fixture.customerID)
	categoryID, serviceID := uuid.New(), uuid.New()
	exec(t, pool, "INSERT INTO categories (id, name, slug) VALUES ($1, 'AC', 'ac')", categoryID)
	exec(t, pool, "INSERT INTO services (id, category_id, name, slug) VALUES ($1, $2, 'AC Service', 'ac-svc')", serviceID, categoryID)
	exec(t, pool, "INSERT INTO service_variants (id, service_id, name, base_price_paise) VALUES ($1, $2, 'Standard', 59900)",
		fixture.variantID, serviceID)
	return fixture
}

func (fixture *discountFixture) create(t *testing.T, svc *booking.Service) booking.Created {
	t.Helper()
	created, err := svc.Create(context.Background(), booking.CreateInput{
		CustomerID: fixture.customerID, AddressID: fixture.addressID, VariantID: fixture.variantID, Quantity: 1,
	})
	if err != nil {
		t.Fatalf("Create: %v", err)
	}
	return created
}

// Absent WithDiscountResolver, the price is unchanged from what this package produced before
// subscriptions existed: ListTotal equals QuotedTotal, both at full list.
//
// Would FAIL if Create's nil-check were inverted (panicking on a nil resolver, or somehow
// applying a phantom discount) — the existing call `booking.NewService(pool)` used throughout
// this test package and every other caller must keep pricing exactly like this.
func TestNoDiscountResolverPricesAtFullList(t *testing.T) {
	fixture := newDiscountFixture(t)
	svc := booking.NewService(fixture.pool)

	created := fixture.create(t, svc)
	if created.QuotedTotal.Paise() != 59_900 {
		t.Errorf("QuotedTotal = %d, want 59900", created.QuotedTotal.Paise())
	}
	if created.ListTotal != created.QuotedTotal {
		t.Errorf("ListTotal (%d) must equal QuotedTotal (%d) with no resolver wired",
			created.ListTotal.Paise(), created.QuotedTotal.Paise())
	}
}

// A wired resolver's answer becomes the quoted total; ListTotal stays the pre-discount price.
//
// Would FAIL against pre-feature code, where WithDiscountResolver and ListTotal do not exist at
// all (a compile error) — and against any Create that forgot to apply the resolver's answer at
// all (QuotedTotal would equal 59900, not the discounted figure).
func TestWithDiscountResolverAppliesItsAnswerToTheQuote(t *testing.T) {
	fixture := newDiscountFixture(t)
	svc := booking.NewService(fixture.pool, booking.WithDiscountResolver(
		func(_ context.Context, _ uuid.UUID, _ time.Time) (int32, error) { return 2000, nil }, // 20% off
	))

	created := fixture.create(t, svc)
	if created.QuotedTotal.Paise() != 47_920 { // 59900 * 0.8
		t.Errorf("QuotedTotal = %d, want 47920 (59900 less 20%%)", created.QuotedTotal.Paise())
	}
	if created.ListTotal.Paise() != 59_900 {
		t.Errorf("ListTotal = %d, want 59900 (the pre-discount price, always recorded)", created.ListTotal.Paise())
	}
}

// The resolver is asked for THIS customer, not some other id it might confuse it with — a
// booking's discount must come from the booking's own customer, never a hardcoded or
// mismatched id.
//
// Would FAIL if Create ever passed the wrong id (e.g. a zero uuid.UUID, or the address id by
// mistake) to the resolver.
func TestDiscountResolverReceivesTheBookingsOwnCustomer(t *testing.T) {
	fixture := newDiscountFixture(t)
	var seenCustomer uuid.UUID
	svc := booking.NewService(fixture.pool, booking.WithDiscountResolver(
		func(_ context.Context, customerID uuid.UUID, _ time.Time) (int32, error) {
			seenCustomer = customerID
			return 0, nil
		},
	))

	fixture.create(t, svc)
	if seenCustomer != fixture.customerID {
		t.Errorf("resolver was asked about customer %s, want %s", seenCustomer, fixture.customerID)
	}
}

// A resolver error fails Create outright and writes NOTHING — the whole point of doing this
// inside the same transaction as the rest of Create is that a failed discount lookup must not
// leave behind an order or a booking priced at some fallback the customer never agreed to.
//
// Would FAIL against an implementation that swallowed the resolver's error (treating it as "no
// discount" and creating the booking anyway) instead of propagating it.
func TestDiscountResolverErrorFailsCreateAndWritesNothing(t *testing.T) {
	fixture := newDiscountFixture(t)
	boom := errors.New("subscription lookup exploded")
	svc := booking.NewService(fixture.pool, booking.WithDiscountResolver(
		func(context.Context, uuid.UUID, time.Time) (int32, error) { return 0, boom },
	))

	_, err := svc.Create(context.Background(), booking.CreateInput{
		CustomerID: fixture.customerID, AddressID: fixture.addressID, VariantID: fixture.variantID, Quantity: 1,
	})
	if !errors.Is(err, boom) {
		t.Fatalf("Create error = %v, want it to wrap the resolver's error", err)
	}

	var count int
	if err := fixture.pool.QueryRow(context.Background(),
		"SELECT count(*) FROM bookings WHERE customer_id = $1", fixture.customerID).Scan(&count); err != nil {
		t.Fatal(err)
	}
	if count != 0 {
		t.Errorf("bookings rows for this customer = %d, want 0 — a failed discount lookup must roll back everything", count)
	}
}
