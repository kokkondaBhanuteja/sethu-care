package catalog_test

// The sellable-requires-an-image rule, from the IMAGE side.
//
// 00031 put that rule in the database rather than in Go so no handler, seed script or psql session
// could route around it — but the trigger it created watches product_models only. Nothing watched
// product_images, so taking the last image away from a sellable model left it sellable with nothing
// to render: the blank customer card the rule exists to prevent, reached from the other direction.
// 00040 closes it (`AFTER DELETE OR UPDATE OF product_model_id ON product_images`), and these are
// the tests that make it stay closed.
//
// THERE IS NO DELETE-IMAGE ENDPOINT TODAY, so every delete below is raw SQL, deliberately. That is
// not a shortcut around a missing service method — it is the point. A Go-level test would only
// prove a Go-level check, and the whole reason this rule lives in the database is that the next
// person to need it may not go through Go at all.

import (
	"context"
	"errors"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/kokkondaBhanuteja/sethu-care/internal/catalog"
	"github.com/kokkondaBhanuteja/sethu-care/internal/money"
)

// sellableModelWithImages seeds a product model carrying imageCount images and flips it sellable
// through the real service, so the model under test reached that state exactly as production does.
func sellableModelWithImages(t *testing.T, products *catalog.Catalog, pool *pgxpool.Pool, imageCount int) uuid.UUID {
	t.Helper()
	modelID := draftModelWithImages(t, products, pool, imageCount)

	updated, err := products.UpdateProductModel(context.Background(), modelID, catalog.ProductModelUpdate{
		Brand: "Whirlpool", Model: "WM-" + modelID.String()[:8], WarrantyMonths: 12,
		ListPrice: money.MustFromRupees("15999"), Description: "d", IsSellable: true,
		ActorID: seedAdminForAudit(t, pool),
	})
	if err != nil {
		t.Fatalf("UpdateProductModel(sellable): %v", err)
	}
	if !updated.IsSellable {
		t.Fatal("the seeded model is not sellable — the rest of this test would prove nothing")
	}
	return modelID
}

// draftModelWithImages is the same seed stopping short of publication: is_sellable stays false.
func draftModelWithImages(t *testing.T, products *catalog.Catalog, pool *pgxpool.Pool, imageCount int) uuid.UUID {
	t.Helper()
	ctx := context.Background()
	adminID := seedAdminForAudit(t, pool)

	model, err := products.CreateProductModel(ctx, catalog.NewProductModel{
		CategoryID: seedCategoryForAudit(t, pool), Brand: "Whirlpool",
		Model: "WM-" + uuid.NewString()[:8], WarrantyMonths: 12,
		ListPrice: money.MustFromRupees("15999"), Description: "d", ActorID: adminID,
	})
	if err != nil {
		t.Fatalf("CreateProductModel: %v", err)
	}
	for index := range imageCount {
		publicID := "sethu-care/products/rule/" + uuid.NewString()[:8]
		if _, err := products.AddProductImage(ctx, model.ID, publicID, adminID); err != nil {
			t.Fatalf("AddProductImage %d: %v", index, err)
		}
	}
	return model.ID
}

func imageCountFor(t *testing.T, pool *pgxpool.Pool, modelID uuid.UUID) int {
	t.Helper()
	var count int
	if err := pool.QueryRow(context.Background(),
		"SELECT count(*) FROM product_images WHERE product_model_id = $1", modelID).Scan(&count); err != nil {
		t.Fatalf("counting product_images: %v", err)
	}
	return count
}

// requireCheckViolation asserts the database refused, and refused with the SQLSTATE the rest of the
// codebase already reads as "an invariant said no" (23514, catalog's isCheckViolation) rather than
// with some unrecognisable failure a caller would have to string-match.
func requireCheckViolation(t *testing.T, err error, what string) {
	t.Helper()
	if err == nil {
		t.Fatalf("%s succeeded — the last image of a sellable product must not be removable", what)
	}
	var pgErr *pgconn.PgError
	if !errors.As(err, &pgErr) {
		t.Fatalf("%s failed with %v, want a PgError carrying SQLSTATE 23514", what, err)
	}
	if pgErr.Code != "23514" {
		t.Fatalf("%s failed with SQLSTATE %s (%s), want 23514 (check_violation)", what, pgErr.Code, pgErr.Message)
	}
}

// TestDeletingTheLastImageOfASellableProductIsRefused is the hole itself, closed.
//
// FAILS against 00031 alone: with no trigger on product_images, the DELETE below simply succeeds,
// the model stays is_sellable = true, and ListSellableProductModels goes on offering a product that
// renders as an empty card.
func TestDeletingTheLastImageOfASellableProductIsRefused(t *testing.T) {
	products, pool := newCatalog(t)
	ctx := context.Background()
	modelID := sellableModelWithImages(t, products, pool, 1)

	_, err := pool.Exec(ctx, "DELETE FROM product_images WHERE product_model_id = $1", modelID)
	requireCheckViolation(t, err, "deleting the only image of a sellable product")

	if got := imageCountFor(t, pool, modelID); got != 1 {
		t.Errorf("images remaining after the refused delete = %d, want 1 — the whole statement must roll back", got)
	}
	var isSellable bool
	if err := pool.QueryRow(ctx, "SELECT is_sellable FROM product_models WHERE id = $1", modelID).Scan(&isSellable); err != nil {
		t.Fatalf("reading is_sellable: %v", err)
	}
	if !isSellable {
		t.Error("the product was unpublished by a refused image delete — 00040 refuses the delete, it does not silently unset is_sellable")
	}
}

// TestBulkDeletingEveryImageOfASellableProductIsRefused is the reason the trigger is AFTER and not
// BEFORE, and the reason this rule is in the database at all.
//
// FAILS against a BEFORE ROW trigger: each row's trigger would see the table as it stood when the
// statement began — one image deleted, the other still present — conclude "there is another image"
// for BOTH rows, and let a seed script or an admin bulk operation empty a live product in one
// statement. An AFTER ROW trigger runs against the finished state and sees the truth.
func TestBulkDeletingEveryImageOfASellableProductIsRefused(t *testing.T) {
	products, pool := newCatalog(t)
	ctx := context.Background()
	modelID := sellableModelWithImages(t, products, pool, 3)

	_, err := pool.Exec(ctx, "DELETE FROM product_images WHERE product_model_id = $1", modelID)
	requireCheckViolation(t, err, "bulk-deleting every image of a sellable product in one statement")

	if got := imageCountFor(t, pool, modelID); got != 3 {
		t.Errorf("images remaining after the refused bulk delete = %d, want 3", got)
	}
}

// TestDeletingASpareImageOfASellableProductIsAllowed pins the other edge: the rule is "never
// imageless", not "never edit the photography". A rule that refused every delete would push admins
// straight back to editing rows by hand, which is the behaviour it is supposed to make unnecessary.
func TestDeletingASpareImageOfASellableProductIsAllowed(t *testing.T) {
	products, pool := newCatalog(t)
	ctx := context.Background()
	modelID := sellableModelWithImages(t, products, pool, 2)

	if _, err := pool.Exec(ctx,
		"DELETE FROM product_images WHERE id = (SELECT id FROM product_images WHERE product_model_id = $1 ORDER BY sort_order DESC LIMIT 1)",
		modelID); err != nil {
		t.Fatalf("deleting one of two images of a sellable product: %v", err)
	}
	if got := imageCountFor(t, pool, modelID); got != 1 {
		t.Errorf("images remaining = %d, want 1", got)
	}
}

// TestDeletingTheLastImageOfADraftProductIsAllowed — an unpublished draft has no customer to show a
// blank card to. Refusing here would make the rule about images rather than about what is on sale.
func TestDeletingTheLastImageOfADraftProductIsAllowed(t *testing.T) {
	products, pool := newCatalog(t)
	ctx := context.Background()
	modelID := draftModelWithImages(t, products, pool, 1)

	if _, err := pool.Exec(ctx, "DELETE FROM product_images WHERE product_model_id = $1", modelID); err != nil {
		t.Fatalf("deleting the last image of a DRAFT product: %v", err)
	}
	if got := imageCountFor(t, pool, modelID); got != 0 {
		t.Errorf("images remaining = %d, want 0", got)
	}
}

// TestDeletingASellableProductStillCascadesToItsImages is the trap this trigger could easily have
// set. product_images.product_model_id is ON DELETE CASCADE, so deleting a sellable model deletes
// its images — and a trigger that only asked "is the model sellable?" would refuse that cascade and
// make sellable products permanently undeletable. The cascade runs as its own command after the
// parent row is gone, so the EXISTS check on product_models sees no model and stands aside.
func TestDeletingASellableProductStillCascadesToItsImages(t *testing.T) {
	products, pool := newCatalog(t)
	ctx := context.Background()
	modelID := sellableModelWithImages(t, products, pool, 2)

	if _, err := pool.Exec(ctx, "DELETE FROM product_models WHERE id = $1", modelID); err != nil {
		t.Fatalf("deleting a sellable product model (its images cascade): %v", err)
	}
	if got := imageCountFor(t, pool, modelID); got != 0 {
		t.Errorf("images left behind by the cascade = %d, want 0", got)
	}
}

// TestReparentingTheLastImageOfASellableProductIsRefused — moving the row empties the model exactly
// as deleting it does, which is why the trigger watches UPDATE OF product_model_id too.
func TestReparentingTheLastImageOfASellableProductIsRefused(t *testing.T) {
	products, pool := newCatalog(t)
	ctx := context.Background()
	sourceID := sellableModelWithImages(t, products, pool, 1)
	destinationID := draftModelWithImages(t, products, pool, 0)

	_, err := pool.Exec(ctx,
		"UPDATE product_images SET product_model_id = $1 WHERE product_model_id = $2", destinationID, sourceID)
	requireCheckViolation(t, err, "re-parenting the only image of a sellable product to another model")

	if got := imageCountFor(t, pool, sourceID); got != 1 {
		t.Errorf("images remaining on the sellable product = %d, want 1", got)
	}
}
