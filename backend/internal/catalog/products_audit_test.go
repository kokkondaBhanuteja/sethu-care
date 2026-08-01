package catalog_test

import (
	"context"
	"encoding/json"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/kokkondaBhanuteja/sethu-care/internal/catalog"
	"github.com/kokkondaBhanuteja/sethu-care/internal/money"
)

// Every write in products.go must audit itself, atomically, with the acting admin's real id —
// the gap this file exists to close (see 2026-08-01's review). Each test below states whether it
// fails against the PREVIOUS (unaudited) shape of products.go, which had no ActorID/actorID
// parameter and no audit.Record call at all: every one of these would fail to compile against
// that code, let alone pass.

func seedCategoryForAudit(t *testing.T, pool *pgxpool.Pool) uuid.UUID {
	t.Helper()
	id := uuid.New()
	execAudit(t, pool, "INSERT INTO categories (id, name, slug) VALUES ($1, 'Appliances', $2)", id, "appliances-"+id.String()[:8])
	return id
}

func seedAdminForAudit(t *testing.T, pool *pgxpool.Pool) uuid.UUID {
	t.Helper()
	id := uuid.New()
	execAudit(t, pool, "INSERT INTO users (id, phone, name, role) VALUES ($1, $2, 'Admin', 'ADMIN')", id, "+9199"+id.String()[:8])
	return id
}

func execAudit(t *testing.T, pool *pgxpool.Pool, sql string, args ...any) {
	t.Helper()
	if _, err := pool.Exec(context.Background(), sql, args...); err != nil {
		t.Fatalf("seed exec: %v\n  %s", err, sql)
	}
}

// countAuditRows counts audit_logs rows for one entity/action/actor triple.
func countAuditRows(t *testing.T, pool *pgxpool.Pool, entityID uuid.UUID, action string, actorID uuid.UUID) int {
	t.Helper()
	var count int
	err := pool.QueryRow(context.Background(),
		`SELECT count(*) FROM audit_logs
		 WHERE entity_type = 'product' AND entity_id = $1 AND action = $2 AND actor_user_id = $3`,
		entityID, action, actorID).Scan(&count)
	if err != nil {
		t.Fatalf("counting audit rows: %v", err)
	}
	return count
}

// auditAfterJSON reads the `after` JSONB column of the single matching audit_logs row.
func auditAfterJSON(t *testing.T, pool *pgxpool.Pool, entityID uuid.UUID, action string) map[string]any {
	t.Helper()
	var raw []byte
	err := pool.QueryRow(context.Background(),
		`SELECT after FROM audit_logs WHERE entity_type = 'product' AND entity_id = $1 AND action = $2`,
		entityID, action).Scan(&raw)
	if err != nil {
		t.Fatalf("reading audit after column: %v", err)
	}
	var after map[string]any
	if err := json.Unmarshal(raw, &after); err != nil {
		t.Fatalf("unmarshalling audit after column: %v", err)
	}
	return after
}

// ---------------------------------------------------------------------------
// 1. Every write records the acting admin's id from the caller — never a made-up default.
//
// FAILS against the unaudited code: CreateProductModel/UpdateProductModel/AddProductImage/
// ReceiveStock took no ActorID/actorID parameter at all, so there is nothing for this test to
// even pass — it would fail to compile, and once ActorID exists but audit.Record is never
// called, every count below is 0 instead of 1.
// ---------------------------------------------------------------------------
func TestProductWritesRecordActorAndAudit(t *testing.T) {
	c, pool := newCatalog(t)
	ctx := context.Background()
	categoryID := seedCategoryForAudit(t, pool)
	adminID := seedAdminForAudit(t, pool)

	product, err := c.CreateProductModel(ctx, catalog.NewProductModel{
		CategoryID: categoryID, Brand: "Whirlpool", Model: "WM-audit-1",
		WarrantyMonths: 24, ListPrice: money.MustFromRupees("15999"), Description: "d",
		ActorID: adminID,
	})
	if err != nil {
		t.Fatalf("CreateProductModel: %v", err)
	}
	if got := countAuditRows(t, pool, product.ID, "PRODUCT_CREATE", adminID); got != 1 {
		t.Errorf("PRODUCT_CREATE audit rows naming %s = %d, want 1", adminID, got)
	}

	editorID := seedAdminForAudit(t, pool) // a DIFFERENT admin edits — proves it is not hardcoded
	updated, err := c.UpdateProductModel(ctx, product.ID, catalog.ProductModelUpdate{
		Brand: "Whirlpool", Model: "WM-audit-1-updated", WarrantyMonths: 24,
		ListPrice: money.MustFromRupees("16999"), Description: "d2", IsSellable: false,
		ActorID: editorID,
	})
	if err != nil {
		t.Fatalf("UpdateProductModel: %v", err)
	}
	if got := countAuditRows(t, pool, product.ID, "PRODUCT_UPDATE", editorID); got != 1 {
		t.Errorf("PRODUCT_UPDATE audit rows naming %s = %d, want 1", editorID, got)
	}
	if got := countAuditRows(t, pool, product.ID, "PRODUCT_UPDATE", adminID); got != 0 {
		t.Errorf("PRODUCT_UPDATE audit rows wrongly naming the FIRST admin %s = %d, want 0", adminID, got)
	}
	if updated.Brand != "Whirlpool" || updated.Model != "WM-audit-1-updated" {
		t.Fatalf("update did not apply: %+v", updated)
	}

	uploaderID := seedAdminForAudit(t, pool)
	if _, err := c.AddProductImage(ctx, product.ID, "sethu-care/products/audit/1", uploaderID); err != nil {
		t.Fatalf("AddProductImage: %v", err)
	}
	if got := countAuditRows(t, pool, product.ID, "PRODUCT_IMAGE_UPLOAD", uploaderID); got != 1 {
		t.Errorf("PRODUCT_IMAGE_UPLOAD audit rows naming %s = %d, want 1", uploaderID, got)
	}

	stockerID := seedAdminForAudit(t, pool)
	serials := []string{"SN-A1", "SN-A2", "SN-A3"}
	if _, err := c.ReceiveStock(ctx, product.ID, serials, stockerID); err != nil {
		t.Fatalf("ReceiveStock: %v", err)
	}
	if got := countAuditRows(t, pool, product.ID, "PRODUCT_RECEIVE_STOCK", stockerID); got != 1 {
		t.Errorf("PRODUCT_RECEIVE_STOCK audit rows naming %s = %d, want 1", stockerID, got)
	}
}

// ---------------------------------------------------------------------------
// 2. receive_stock's audit entry captures HOW MANY units were received, not merely that some
// were. "An admin touched stock" is not useful six months later; "this admin added 3 units of
// this model" is.
//
// FAILS against a version that calls audit.Record with only e.g. the serial list and no Count
// field (or that never calls audit.Record at all, per test 1 above).
// ---------------------------------------------------------------------------
func TestReceiveStockAuditRecordsCount(t *testing.T) {
	c, pool := newCatalog(t)
	ctx := context.Background()
	categoryID := seedCategoryForAudit(t, pool)
	adminID := seedAdminForAudit(t, pool)

	product, err := c.CreateProductModel(ctx, catalog.NewProductModel{
		CategoryID: categoryID, Brand: "LG", Model: "FR-audit-1",
		WarrantyMonths: 12, ListPrice: money.MustFromRupees("31999"), Description: "d",
		ActorID: adminID,
	})
	if err != nil {
		t.Fatalf("CreateProductModel: %v", err)
	}

	serials := []string{"SN-C1", "SN-C2", "SN-C3", "SN-C4"}
	if _, err := c.ReceiveStock(ctx, product.ID, serials, adminID); err != nil {
		t.Fatalf("ReceiveStock: %v", err)
	}

	after := auditAfterJSON(t, pool, product.ID, "PRODUCT_RECEIVE_STOCK")
	count, ok := after["count"].(float64) // JSON numbers unmarshal as float64
	if !ok || int(count) != len(serials) {
		t.Errorf("audit after.count = %v (ok=%v), want %d", after["count"], ok, len(serials))
	}
	serialNumbers, ok := after["serial_numbers"].([]any)
	if !ok || len(serialNumbers) != len(serials) {
		t.Errorf("audit after.serial_numbers = %v (ok=%v), want %d entries", after["serial_numbers"], ok, len(serials))
	}
}

// ---------------------------------------------------------------------------
// 3. The write and its audit entry are ATOMIC: if the audit half cannot be written, the whole
// transaction rolls back and the domain write never took effect either.
//
// This drives the REAL production methods (not a reimplemented transaction body) with an
// ActorID that names no real user. product_models/product_images/product_units carry no FK to
// users at all, so the domain write itself would happily succeed — only audit_logs.actor_user_id
// (REFERENCES users(id)) rejects it. That makes this a STRONGER atomicity signal than it might
// look: unlike a case where the domain write's own FK would fail first, here the domain
// statement is proven to have been staged and then rolled back specifically because of the
// audit failure, not because the domain write was rejected on its own.
//
// FAILS against a version where the domain write and audit.Record run as two separate,
// sequential transactions (or where the domain write happens outside storage.InTx at all): the
// domain row would survive, showing up as a "won" row count below of 1 or more instead of 0.
// ---------------------------------------------------------------------------
func TestProductWritesAndAuditAreAtomic(t *testing.T) {
	c, pool := newCatalog(t)
	ctx := context.Background()
	categoryID := seedCategoryForAudit(t, pool)
	realAdminID := seedAdminForAudit(t, pool)
	bogusAdminID := uuid.New() // never inserted into users

	t.Run("CreateProductModel", func(t *testing.T) {
		_, err := c.CreateProductModel(ctx, catalog.NewProductModel{
			CategoryID: categoryID, Brand: "Bogus", Model: "Rollback-Create",
			WarrantyMonths: 12, ListPrice: money.MustFromRupees("999"), Description: "d",
			ActorID: bogusAdminID,
		})
		if err == nil {
			t.Fatal("expected an error from the bogus actor's audit FK violation")
		}
		var count int
		if scanErr := pool.QueryRow(ctx, "SELECT count(*) FROM product_models WHERE model = 'Rollback-Create'").Scan(&count); scanErr != nil {
			t.Fatalf("counting product_models: %v", scanErr)
		}
		if count != 0 {
			t.Errorf("product_models rows after the rolled-back create = %d, want 0", count)
		}
	})

	t.Run("UpdateProductModel", func(t *testing.T) {
		product, err := c.CreateProductModel(ctx, catalog.NewProductModel{
			CategoryID: categoryID, Brand: "Real", Model: "Rollback-Update",
			WarrantyMonths: 12, ListPrice: money.MustFromRupees("999"), Description: "original",
			ActorID: realAdminID,
		})
		if err != nil {
			t.Fatalf("seeding product to update: %v", err)
		}
		_, err = c.UpdateProductModel(ctx, product.ID, catalog.ProductModelUpdate{
			Brand: "Real", Model: "Rollback-Update", WarrantyMonths: 12,
			ListPrice: money.MustFromRupees("999"), Description: "changed", IsSellable: false,
			ActorID: bogusAdminID,
		})
		if err == nil {
			t.Fatal("expected an error from the bogus actor's audit FK violation")
		}
		var description string
		if scanErr := pool.QueryRow(ctx, "SELECT description FROM product_models WHERE id = $1", product.ID).Scan(&description); scanErr != nil {
			t.Fatalf("reading product_models: %v", scanErr)
		}
		if description != "original" {
			t.Errorf("description = %q after the rolled-back update, want %q", description, "original")
		}
	})

	t.Run("AddProductImage", func(t *testing.T) {
		product, err := c.CreateProductModel(ctx, catalog.NewProductModel{
			CategoryID: categoryID, Brand: "Real", Model: "Rollback-Image",
			WarrantyMonths: 12, ListPrice: money.MustFromRupees("999"), Description: "d",
			ActorID: realAdminID,
		})
		if err != nil {
			t.Fatalf("seeding product for image: %v", err)
		}
		_, err = c.AddProductImage(ctx, product.ID, "sethu-care/products/rollback/1", bogusAdminID)
		if err == nil {
			t.Fatal("expected an error from the bogus actor's audit FK violation")
		}
		var count int
		if scanErr := pool.QueryRow(ctx, "SELECT count(*) FROM product_images WHERE product_model_id = $1", product.ID).Scan(&count); scanErr != nil {
			t.Fatalf("counting product_images: %v", scanErr)
		}
		if count != 0 {
			t.Errorf("product_images rows after the rolled-back upload = %d, want 0", count)
		}
	})

	t.Run("ReceiveStock", func(t *testing.T) {
		product, err := c.CreateProductModel(ctx, catalog.NewProductModel{
			CategoryID: categoryID, Brand: "Real", Model: "Rollback-Stock",
			WarrantyMonths: 12, ListPrice: money.MustFromRupees("999"), Description: "d",
			ActorID: realAdminID,
		})
		if err != nil {
			t.Fatalf("seeding product for stock: %v", err)
		}
		_, err = c.ReceiveStock(ctx, product.ID, []string{"SN-ROLLBACK-1", "SN-ROLLBACK-2"}, bogusAdminID)
		if err == nil {
			t.Fatal("expected an error from the bogus actor's audit FK violation")
		}
		var count int
		if scanErr := pool.QueryRow(ctx, "SELECT count(*) FROM product_units WHERE product_model_id = $1", product.ID).Scan(&count); scanErr != nil {
			t.Fatalf("counting product_units: %v", scanErr)
		}
		if count != 0 {
			t.Errorf("product_units rows after the rolled-back receive = %d, want 0", count)
		}
	})
}
