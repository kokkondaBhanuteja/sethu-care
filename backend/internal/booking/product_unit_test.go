package booking_test

import (
	"context"
	"errors"
	"sync"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/kokkondaBhanuteja/sethu-care/internal/booking"
	"github.com/kokkondaBhanuteja/sethu-care/internal/storage/storagetest"
)

// C3 review IMPORTANT 3: internal/app's appliance.sold consumer checks
// booking.Service.ExistsForProductUnit before calling Create — a check-then-act guard, same shape
// as every other idempotency check this slice ships with, and until 00035's
// bookings_product_unit_id_unique_idx nothing backed it structurally. These tests exercise the
// database-level backstop directly, against booking.Create (not the consumer), so they FAIL
// against the code as it stood before this index and CreateBooking's unique-violation translation
// existed: the second concurrent Create would have succeeded outright (a second real booking) or
// surfaced a raw, unclassified pgx error instead of the typed ErrProductUnitAlreadyBooked.

// seedCustomerAddressAndVariant is seedBooking's setup half, plus a service variant — everything
// booking.Create needs besides a product_unit_id.
func seedCustomerAddressAndVariant(t *testing.T, pool *pgxpool.Pool) (customerID, addressID, variantID uuid.UUID) {
	t.Helper()
	customerID = uuid.New()
	exec(t, pool, "INSERT INTO users (id, phone, name, role) VALUES ($1, $2, 'Test Customer', 'CUSTOMER')",
		customerID, "+9190001"+customerID.String()[:4])
	addressID = uuid.New()
	exec(t, pool, `INSERT INTO addresses (id, user_id, line1, city, pincode, geog)
		VALUES ($1, $2, '1 Test Rd', 'Bengaluru', '560001', ST_MakePoint(77.5946, 12.9716)::geography)`,
		addressID, customerID)

	categoryID, serviceID := uuid.New(), uuid.New()
	exec(t, pool, "INSERT INTO categories (id, name, slug) VALUES ($1, 'Installation', $2)", categoryID, "installation-"+categoryID.String()[:8])
	exec(t, pool, "INSERT INTO services (id, category_id, name, slug, assignment_mode) VALUES ($1, $2, 'Appliance Installation', $3, 'MANUAL')",
		serviceID, categoryID, "appliance-installation-"+serviceID.String()[:8])
	variantID = uuid.New()
	exec(t, pool, "INSERT INTO service_variants (id, service_id, name, base_price_paise) VALUES ($1, $2, 'Standard Installation', 69900)",
		variantID, serviceID)
	return customerID, addressID, variantID
}

// seedProductUnit creates a product model and one unsold unit — enough for a product_unit_id to
// reference; ownership/sale details are irrelevant to these tests, which only need a valid FK.
func seedProductUnit(t *testing.T, pool *pgxpool.Pool) uuid.UUID {
	t.Helper()
	productCategoryID, modelID, unitID := uuid.New(), uuid.New(), uuid.New()
	exec(t, pool, "INSERT INTO categories (id, name, slug) VALUES ($1, 'Appliances', $2)", productCategoryID, "appliances-"+productCategoryID.String()[:8])
	exec(t, pool, "INSERT INTO product_models (id, category_id, brand, model, warranty_months) VALUES ($1, $2, 'Whirlpool', $3, 12)",
		modelID, productCategoryID, "WM-"+modelID.String()[:8])
	exec(t, pool, "INSERT INTO product_units (id, product_model_id, serial_number) VALUES ($1, $2, $3)",
		unitID, modelID, "SN-"+unitID.String()[:10])
	return unitID
}

// ---------------------------------------------------------------------------
// 1. A second Create for the SAME product_unit_id is refused cleanly (ErrProductUnitAlreadyBooked),
// not merely discouraged — sequential, so this is the simplest possible reproduction of the rule.
// FAILS against the pre-index code by SUCCEEDING (a second real booking row exists for one
// serial) instead of erroring.
// ---------------------------------------------------------------------------
func TestCreateRefusesASecondBookingForTheSameProductUnit(t *testing.T) {
	pool := storagetest.NewPool(t, migrationsDir)
	svc := booking.NewService(pool)
	ctx := context.Background()

	customerID, addressID, variantID := seedCustomerAddressAndVariant(t, pool)
	productUnitID := seedProductUnit(t, pool)

	first, err := svc.Create(ctx, booking.CreateInput{
		CustomerID: customerID, AddressID: addressID, VariantID: variantID, Quantity: 1,
		ProductUnitID: &productUnitID,
	})
	if err != nil {
		t.Fatalf("first Create: %v", err)
	}
	if first.QuotedTotal.Paise() != 0 {
		t.Errorf("first booking quoted total = %d, want 0", first.QuotedTotal.Paise())
	}

	_, err = svc.Create(ctx, booking.CreateInput{
		CustomerID: customerID, AddressID: addressID, VariantID: variantID, Quantity: 1,
		ProductUnitID: &productUnitID,
	})
	if !errors.Is(err, booking.ErrProductUnitAlreadyBooked) {
		t.Fatalf("second Create error = %v, want ErrProductUnitAlreadyBooked", err)
	}

	var bookingCount int
	if err := pool.QueryRow(ctx, "SELECT count(*) FROM bookings WHERE product_unit_id=$1", productUnitID).Scan(&bookingCount); err != nil {
		t.Fatal(err)
	}
	if bookingCount != 1 {
		t.Errorf("bookings for this product unit = %d, want exactly 1", bookingCount)
	}
}

// ---------------------------------------------------------------------------
// 2. THE CONCURRENCY TEST. Two callers race to create a delivery booking for the SAME
// product_unit_id — the exact scenario ExistsForProductUnit's check-then-act cannot close on its
// own (two outbox worker instances redelivering the same appliance.sold event, genuinely
// concurrently). FAILS against the pre-index schema: without a structural guard, BOTH Create
// calls can pass (no unique index to catch the race), leaving two booking rows referencing one
// serial — the same kind of double-sale bug the claim step's own concurrency test targets, one
// layer up.
// ---------------------------------------------------------------------------
func TestCreateIsSafeUnderConcurrentClaimsForTheSameProductUnit(t *testing.T) {
	pool := storagetest.NewPool(t, migrationsDir)
	svc := booking.NewService(pool)
	ctx := context.Background()

	customerID, addressID, variantID := seedCustomerAddressAndVariant(t, pool)
	productUnitID := seedProductUnit(t, pool)

	in := booking.CreateInput{
		CustomerID: customerID, AddressID: addressID, VariantID: variantID, Quantity: 1,
		ProductUnitID: &productUnitID,
	}

	const concurrentCreates = 2
	results := make([]booking.Created, concurrentCreates)
	createErrors := make([]error, concurrentCreates)
	var startingLine sync.WaitGroup
	startingLine.Add(1)
	var creates sync.WaitGroup
	for index := range results {
		creates.Add(1)
		go func(index int) {
			defer creates.Done()
			startingLine.Wait()
			results[index], createErrors[index] = svc.Create(ctx, in)
		}(index)
	}
	startingLine.Done()
	creates.Wait()

	var succeeded, refused int
	for index, err := range createErrors {
		switch {
		case err == nil:
			succeeded++
		case errors.Is(err, booking.ErrProductUnitAlreadyBooked):
			refused++
		default:
			t.Errorf("create %d returned an unexpected error: %v", index, err)
		}
	}
	if succeeded != 1 || refused != 1 {
		t.Errorf("succeeded/refused split across %d concurrent creates = %d/%d, want exactly 1/1", concurrentCreates, succeeded, refused)
	}

	var bookingCount int
	if err := pool.QueryRow(ctx, "SELECT count(*) FROM bookings WHERE product_unit_id=$1", productUnitID).Scan(&bookingCount); err != nil {
		t.Fatal(err)
	}
	if bookingCount != 1 {
		t.Errorf("bookings for this product unit after the race = %d, want exactly 1", bookingCount)
	}
}
