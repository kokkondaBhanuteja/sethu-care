package catalog

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/kokkondaBhanuteja/sethu-care/internal/audit"
	"github.com/kokkondaBhanuteja/sethu-care/internal/money"
	"github.com/kokkondaBhanuteja/sethu-care/internal/storage"
	"github.com/kokkondaBhanuteja/sethu-care/internal/storage/sqlcgen"
)

// The appliance store's catalogue (slice C1 — see
// docs/superpowers/specs/2026-08-01-appliance-store-design.md). product_models and
// product_units already existed and were already the right inventory model: a product_unit
// with sold_at IS NULL is available stock, counted live, never a stored counter. This file
// adds the sellable fields, product_images, and the reads/writes C1 needs.

var (
	ErrProductModelNotFound = errors.New("catalog: product model not found")
	// ErrProductModelDuplicate mirrors the DB's UNIQUE (brand, model): two models cannot
	// describe the same appliance.
	ErrProductModelDuplicate = errors.New("catalog: a product with this brand and model already exists")
	// ErrProductRequiresImage is the Go-side name for the product_models_sellable_requires_image
	// trigger's refusal (00031_product_catalogue_and_images.sql) — the trigger is the actual
	// enforcement point (it cannot be bypassed by a future handler or a direct psql UPDATE);
	// this is only the translation of that refusal into a typed domain error.
	ErrProductRequiresImage = errors.New("catalog: a product cannot be marked sellable with no image")
	ErrSerialNumberTaken    = errors.New("catalog: a unit with this serial number already exists")
)

// ProductImage is one photo of a product model, identified by its Cloudinary public_id —
// never a url. A url bakes in a transformation and an account, both of which change; the
// display url is derived at render time from the cloud name.
type ProductImage struct {
	ID             uuid.UUID
	ProductModelID uuid.UUID
	PublicID       string
	SortOrder      int32
}

// ProductUnit is one physical, serial-numbered appliance. OwnerUserID/SoldAt/WarrantyExpiresAt
// are all nil until the unit is sold (C3) — that is what makes "available stock" simply "the
// units where SoldAt is nil", not a column anyone increments or decrements.
type ProductUnit struct {
	ID                uuid.UUID
	ProductModelID    uuid.UUID
	SerialNumber      string
	OwnerUserID       *uuid.UUID
	SoldAt            *time.Time
	WarrantyExpiresAt *time.Time
}

// ProductModel is an appliance we know about. IsSellable distinguishes an appliance we
// service but do not sell (false) from one in the store (true) — the same table serves both,
// because it is the same appliance either way.
//
// Images and AvailableUnits are populated by the read that returns this value; a method that
// does not need them (e.g. a plain lookup used internally) may leave them zero. Every
// exported read in this file populates both, so a caller of ListProductModels/
// ListSellableProductModels/GetProductModel/GetSellableProductModel never has to guess.
type ProductModel struct {
	ID             uuid.UUID
	CategoryID     uuid.UUID
	Brand          string
	Model          string
	WarrantyMonths int32
	ListPrice      money.Money
	IsSellable     bool
	Description    string
	Images         []ProductImage
	AvailableUnits int
	TotalUnits     int
}

// ---- reads ------------------------------------------------------------------------------

// ListSellableProductModels is the customer browse read: is_sellable is the only filter, so a
// draft product an admin has not finished setting up never reaches a customer.
func (catalog *Catalog) ListSellableProductModels(ctx context.Context) ([]ProductModel, error) {
	queries := sqlcgen.New(catalog.pool)
	rows, err := queries.ListSellableProductModels(ctx)
	if err != nil {
		return nil, fmt.Errorf("listing sellable products: %w", err)
	}
	models := make([]ProductModel, len(rows))
	for index, row := range rows {
		models[index] = ProductModel{
			ID: row.ID, CategoryID: row.CategoryID, Brand: row.Brand, Model: row.Model,
			WarrantyMonths: row.WarrantyMonths, ListPrice: row.ListPricePaise,
			IsSellable: row.IsSellable, Description: row.Description,
		}
	}
	return catalog.attachImagesAndAvailability(ctx, models, false)
}

// ListProductModels is the admin catalogue read: every model, sellable or still a draft, with
// total unit counts alongside available ones.
func (catalog *Catalog) ListProductModels(ctx context.Context) ([]ProductModel, error) {
	queries := sqlcgen.New(catalog.pool)
	rows, err := queries.ListProductModels(ctx)
	if err != nil {
		return nil, fmt.Errorf("listing products: %w", err)
	}
	models := make([]ProductModel, len(rows))
	for index, row := range rows {
		models[index] = ProductModel{
			ID: row.ID, CategoryID: row.CategoryID, Brand: row.Brand, Model: row.Model,
			WarrantyMonths: row.WarrantyMonths, ListPrice: row.ListPricePaise,
			IsSellable: row.IsSellable, Description: row.Description,
		}
	}
	return catalog.attachImagesAndAvailability(ctx, models, true)
}

// GetProductModel is the admin detail read: any model, regardless of is_sellable.
func (catalog *Catalog) GetProductModel(ctx context.Context, id uuid.UUID) (ProductModel, error) {
	queries := sqlcgen.New(catalog.pool)
	row, err := queries.GetProductModel(ctx, id)
	if errors.Is(err, pgx.ErrNoRows) {
		return ProductModel{}, ErrProductModelNotFound
	}
	if err != nil {
		return ProductModel{}, fmt.Errorf("reading product: %w", err)
	}
	model := ProductModel{
		ID: row.ID, CategoryID: row.CategoryID, Brand: row.Brand, Model: row.Model,
		WarrantyMonths: row.WarrantyMonths, ListPrice: row.ListPricePaise,
		IsSellable: row.IsSellable, Description: row.Description,
	}
	return catalog.attachOne(ctx, model, true)
}

// GetSellableProductModel is the customer detail read. A draft (is_sellable = false) is
// ErrProductModelNotFound here — not merely hidden from the list, refused by id too, so a
// guessed or shared id cannot leak a product before it is ready.
func (catalog *Catalog) GetSellableProductModel(ctx context.Context, id uuid.UUID) (ProductModel, error) {
	model, err := catalog.GetProductModel(ctx, id)
	if err != nil {
		return ProductModel{}, err
	}
	if !model.IsSellable {
		return ProductModel{}, ErrProductModelNotFound
	}
	model.TotalUnits = 0 // admin-only figure; never leaked to the customer read
	return model, nil
}

// attachImagesAndAvailability batch-loads images and available-unit counts for a LIST read —
// one query for every model's images and one for every model's availability, rather than one
// pair per row (the same shape ListServices already uses for variants).
func (catalog *Catalog) attachImagesAndAvailability(ctx context.Context, models []ProductModel, includeTotals bool) ([]ProductModel, error) {
	if len(models) == 0 {
		return models, nil
	}
	queries := sqlcgen.New(catalog.pool)

	ids := make([]uuid.UUID, len(models))
	for index, model := range models {
		ids[index] = model.ID
	}

	imageRows, err := queries.ListProductImagesByModels(ctx, ids)
	if err != nil {
		return nil, fmt.Errorf("listing product images: %w", err)
	}
	imagesByModel := make(map[uuid.UUID][]ProductImage, len(models))
	for _, imageRow := range imageRows {
		imagesByModel[imageRow.ProductModelID] = append(imagesByModel[imageRow.ProductModelID], ProductImage{
			ID: imageRow.ID, ProductModelID: imageRow.ProductModelID, PublicID: imageRow.PublicID, SortOrder: imageRow.SortOrder,
		})
	}

	availableRows, err := queries.CountAvailableProductUnitsByModel(ctx, ids)
	if err != nil {
		return nil, fmt.Errorf("counting available product units: %w", err)
	}
	availableByModel := make(map[uuid.UUID]int, len(models))
	for _, availableRow := range availableRows {
		availableByModel[availableRow.ProductModelID] = int(availableRow.Available)
	}

	for index := range models {
		models[index].Images = imagesByModel[models[index].ID]
		models[index].AvailableUnits = availableByModel[models[index].ID]
		if includeTotals {
			total, err := queries.CountProductUnits(ctx, models[index].ID)
			if err != nil {
				return nil, fmt.Errorf("counting product units: %w", err)
			}
			models[index].TotalUnits = int(total)
		}
	}
	return models, nil
}

// attachOne is attachImagesAndAvailability for a single-model DETAIL read.
func (catalog *Catalog) attachOne(ctx context.Context, model ProductModel, includeTotal bool) (ProductModel, error) {
	models, err := catalog.attachImagesAndAvailability(ctx, []ProductModel{model}, includeTotal)
	if err != nil {
		return ProductModel{}, err
	}
	return models[0], nil
}

// ---- audit snapshots ----------------------------------------------------------------------
//
// Every write below runs inside storage.InTx and calls audit.Record with the SAME tx as the
// domain write, so the two commit together or not at all (mirrors internal/providerops'
// standing writes and internal/ledger's DepositOnBehalf exactly — see those packages before
// changing this shape). The acting admin always comes from the caller's ActorID/actorID
// parameter, which internal/httpapi's admin_products.go populates from userFromContext(ctx) —
// NEVER from a request body field, the same rule admin_booking_actions.go's logCallAttempt
// documents: a forgeable actor makes the whole trail worthless.

// productModelSnapshot is the before/after image CreateProductModel and UpdateProductModel
// record. Built from the already-assembled ProductModel so both call sites share one type,
// even though CreateProductModelRow/UpdateProductModelRow/GetProductModelRow are three
// distinct sqlc-generated types.
type productModelSnapshot struct {
	CategoryID     uuid.UUID `json:"category_id"`
	Brand          string    `json:"brand"`
	Model          string    `json:"model"`
	WarrantyMonths int32     `json:"warranty_months"`
	ListPricePaise int64     `json:"list_price_paise"`
	Description    string    `json:"description"`
	IsSellable     bool      `json:"is_sellable"`
}

func toProductModelSnapshot(model ProductModel) productModelSnapshot {
	return productModelSnapshot{
		CategoryID: model.CategoryID, Brand: model.Brand, Model: model.Model,
		WarrantyMonths: model.WarrantyMonths, ListPricePaise: model.ListPrice.Paise(),
		Description: model.Description, IsSellable: model.IsSellable,
	}
}

// productImageSnapshot is what AddProductImage records — there is no "before" (an image either
// did not exist or did, this is always an addition), so only the After half is used.
type productImageSnapshot struct {
	PublicID  string `json:"public_id"`
	SortOrder int32  `json:"sort_order"`
}

// receiveStockSnapshot is what ReceiveStock records. Count is redundant with
// len(SerialNumbers) but is its own field on purpose: "an admin touched stock" six months from
// now is not useful, "this admin added N units" is, and a reader of the audit_logs row should
// not have to count a JSON array to answer that.
type receiveStockSnapshot struct {
	SerialNumbers []string `json:"serial_numbers"`
	Count         int      `json:"count"`
}

// ---- writes (admin) ---------------------------------------------------------------------

type NewProductModel struct {
	CategoryID     uuid.UUID
	Brand          string
	Model          string
	WarrantyMonths int32
	ListPrice      money.Money
	Description    string
	// ActorID is the admin creating this product — from the token, never the request body.
	ActorID uuid.UUID
}

// CreateProductModel always creates a draft (is_sellable = false). There is no path to create
// an already-sellable product in one call: no product_images row can reference a model that
// does not exist yet, so the trigger would refuse it anyway. Upload images, then
// UpdateProductModel to flip it sellable.
func (catalog *Catalog) CreateProductModel(ctx context.Context, in NewProductModel) (ProductModel, error) {
	if err := in.ListPrice.RequireNonNegative(); err != nil {
		return ProductModel{}, err
	}

	var model ProductModel
	err := storage.InTx(ctx, catalog.pool, func(tx pgx.Tx) error {
		row, err := sqlcgen.New(tx).CreateProductModel(ctx, sqlcgen.CreateProductModelParams{
			CategoryID: in.CategoryID, Brand: in.Brand, Model: in.Model,
			WarrantyMonths: in.WarrantyMonths, ListPricePaise: in.ListPrice, Description: in.Description,
		})
		if err != nil {
			return err
		}
		model = ProductModel{
			ID: row.ID, CategoryID: row.CategoryID, Brand: row.Brand, Model: row.Model,
			WarrantyMonths: row.WarrantyMonths, ListPrice: row.ListPricePaise,
			IsSellable: row.IsSellable, Description: row.Description,
		}
		return audit.Record(ctx, tx, audit.Entry{
			ActorUserID: &in.ActorID,
			Action:      "PRODUCT_CREATE",
			EntityType:  "product",
			EntityID:    model.ID,
			After:       toProductModelSnapshot(model),
		})
	})
	if isForeignKeyViolation(err) {
		return ProductModel{}, ErrCategoryNotFound
	}
	if isUniqueViolation(err) {
		return ProductModel{}, ErrProductModelDuplicate
	}
	if err != nil {
		return ProductModel{}, fmt.Errorf("creating product: %w", err)
	}
	return catalog.attachOne(ctx, model, true)
}

type ProductModelUpdate struct {
	Brand          string
	Model          string
	WarrantyMonths int32
	ListPrice      money.Money
	Description    string
	IsSellable     bool
	// ActorID is the admin editing this product — from the token, never the request body.
	ActorID uuid.UUID
}

// UpdateProductModel edits the whole editable row, including IsSellable. Setting IsSellable
// true on a model with no product_images row fails at the database (the
// product_models_sellable_requires_image trigger) and surfaces here as
// ErrProductRequiresImage — this function does not duplicate that check, because a check
// re-implemented in two places is a check that can drift; the trigger is the one place it
// cannot be bypassed.
func (catalog *Catalog) UpdateProductModel(ctx context.Context, id uuid.UUID, in ProductModelUpdate) (ProductModel, error) {
	if err := in.ListPrice.RequireNonNegative(); err != nil {
		return ProductModel{}, err
	}

	var model ProductModel
	err := storage.InTx(ctx, catalog.pool, func(tx pgx.Tx) error {
		queries := sqlcgen.New(tx)

		beforeRow, err := queries.GetProductModel(ctx, id)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrProductModelNotFound
		}
		if err != nil {
			return fmt.Errorf("reading product before update: %w", err)
		}
		before := toProductModelSnapshot(ProductModel{
			CategoryID: beforeRow.CategoryID, Brand: beforeRow.Brand, Model: beforeRow.Model,
			WarrantyMonths: beforeRow.WarrantyMonths, ListPrice: beforeRow.ListPricePaise,
			IsSellable: beforeRow.IsSellable, Description: beforeRow.Description,
		})

		row, err := queries.UpdateProductModel(ctx, sqlcgen.UpdateProductModelParams{
			ID: id, Brand: in.Brand, Model: in.Model, WarrantyMonths: in.WarrantyMonths,
			ListPricePaise: in.ListPrice, Description: in.Description, IsSellable: in.IsSellable,
		})
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrProductModelNotFound
		}
		if err != nil {
			return err
		}
		model = ProductModel{
			ID: row.ID, CategoryID: row.CategoryID, Brand: row.Brand, Model: row.Model,
			WarrantyMonths: row.WarrantyMonths, ListPrice: row.ListPricePaise,
			IsSellable: row.IsSellable, Description: row.Description,
		}
		return audit.Record(ctx, tx, audit.Entry{
			ActorUserID: &in.ActorID,
			Action:      "PRODUCT_UPDATE",
			EntityType:  "product",
			EntityID:    id,
			Before:      before,
			After:       toProductModelSnapshot(model),
		})
	})
	if errors.Is(err, ErrProductModelNotFound) {
		return ProductModel{}, ErrProductModelNotFound
	}
	if isCheckViolation(err) {
		return ProductModel{}, ErrProductRequiresImage
	}
	if isUniqueViolation(err) {
		return ProductModel{}, ErrProductModelDuplicate
	}
	if err != nil {
		return ProductModel{}, fmt.Errorf("updating product: %w", err)
	}
	return catalog.attachOne(ctx, model, true)
}

// AddProductImage records an already-uploaded (and already signature-verified — see
// httpapi's product image handler, which mirrors photos.go) Cloudinary image against a
// product model. sort_order is assigned by the server as "how many images this model already
// has", so callers never have to coordinate ordering among themselves.
func (catalog *Catalog) AddProductImage(ctx context.Context, productModelID uuid.UUID, publicID string, actorID uuid.UUID) (ProductImage, error) {
	var image ProductImage
	err := storage.InTx(ctx, catalog.pool, func(tx pgx.Tx) error {
		queries := sqlcgen.New(tx)
		existing, err := queries.CountProductImages(ctx, productModelID)
		if err != nil {
			return fmt.Errorf("counting existing product images: %w", err)
		}
		row, err := queries.CreateProductImage(ctx, sqlcgen.CreateProductImageParams{
			ProductModelID: productModelID, PublicID: publicID, SortOrder: int32(existing),
		})
		if err != nil {
			return err
		}
		image = ProductImage{ID: row.ID, ProductModelID: row.ProductModelID, PublicID: row.PublicID, SortOrder: row.SortOrder}
		return audit.Record(ctx, tx, audit.Entry{
			ActorUserID: &actorID,
			Action:      "PRODUCT_IMAGE_UPLOAD",
			EntityType:  "product",
			EntityID:    productModelID,
			After:       productImageSnapshot{PublicID: image.PublicID, SortOrder: image.SortOrder},
		})
	})
	if isForeignKeyViolation(err) {
		return ProductImage{}, ErrProductModelNotFound
	}
	if err != nil {
		return ProductImage{}, fmt.Errorf("recording product image: %w", err)
	}
	return image, nil
}

// ListProductImages lists one model's images, in display order.
func (catalog *Catalog) ListProductImages(ctx context.Context, productModelID uuid.UUID) ([]ProductImage, error) {
	rows, err := sqlcgen.New(catalog.pool).ListProductImages(ctx, productModelID)
	if err != nil {
		return nil, fmt.Errorf("listing product images: %w", err)
	}
	images := make([]ProductImage, len(rows))
	for index, row := range rows {
		images[index] = ProductImage{ID: row.ID, ProductModelID: row.ProductModelID, PublicID: row.PublicID, SortOrder: row.SortOrder}
	}
	return images, nil
}

// ReceiveStock adds unsold, unowned units to a product model's inventory — this is what makes
// it buyable later (C2/C3). It does not touch any counter: availability is (and remains)
// purely the count of product_units rows with sold_at IS NULL.
//
// This is the inventory movement that matters most to have an answer for later: "who added
// these forty serials, and when" is exactly what the audit entry below exists to answer — its
// After snapshot carries both the full serial list and Count, so a reader never has to count a
// JSON array to know how many units one admin action added.
func (catalog *Catalog) ReceiveStock(ctx context.Context, productModelID uuid.UUID, serialNumbers []string, actorID uuid.UUID) ([]ProductUnit, error) {
	// Whether the list is non-empty is a request-SHAPE validation (like createCategory's
	// name/slug check in httpapi/catalog.go), not a domain rule, so it is the caller's job to
	// reject an empty list before this is invoked.
	var units []ProductUnit
	err := storage.InTx(ctx, catalog.pool, func(tx pgx.Tx) error {
		rows, err := sqlcgen.New(tx).ReceiveProductUnits(ctx, sqlcgen.ReceiveProductUnitsParams{
			ProductModelID: productModelID, SerialNumbers: serialNumbers,
		})
		if err != nil {
			return err
		}
		units = make([]ProductUnit, len(rows))
		for index, row := range rows {
			units[index] = toProductUnit(row)
		}
		return audit.Record(ctx, tx, audit.Entry{
			ActorUserID: &actorID,
			Action:      "PRODUCT_RECEIVE_STOCK",
			EntityType:  "product",
			EntityID:    productModelID,
			After:       receiveStockSnapshot{SerialNumbers: serialNumbers, Count: len(serialNumbers)},
		})
	})
	if isForeignKeyViolation(err) {
		return nil, ErrProductModelNotFound
	}
	if isUniqueViolation(err) {
		return nil, ErrSerialNumberTaken
	}
	if err != nil {
		return nil, fmt.Errorf("receiving stock: %w", err)
	}
	return units, nil
}

// ListStock lists every unit ever received for a model — sold and unsold alike — for the
// admin inventory view.
func (catalog *Catalog) ListStock(ctx context.Context, productModelID uuid.UUID) ([]ProductUnit, error) {
	rows, err := sqlcgen.New(catalog.pool).ListProductUnits(ctx, productModelID)
	if err != nil {
		return nil, fmt.Errorf("listing stock: %w", err)
	}
	units := make([]ProductUnit, len(rows))
	for index, row := range rows {
		units[index] = toProductUnit(row)
	}
	return units, nil
}

// CountAvailableUnits is the availability read in isolation — exported mainly so tests can
// assert it directly against product_units rather than any cached or derived field: the proof
// that there is no counter is that this always re-reads sold_at live.
func (catalog *Catalog) CountAvailableUnits(ctx context.Context, productModelID uuid.UUID) (int, error) {
	count, err := sqlcgen.New(catalog.pool).CountAvailableProductUnits(ctx, productModelID)
	if err != nil {
		return 0, fmt.Errorf("counting available units: %w", err)
	}
	return int(count), nil
}

func toProductUnit(row sqlcgen.ProductUnit) ProductUnit {
	unit := ProductUnit{ID: row.ID, ProductModelID: row.ProductModelID, SerialNumber: row.SerialNumber, OwnerUserID: row.OwnerUserID}
	if row.SoldAt.Valid {
		soldAt := row.SoldAt.Time
		unit.SoldAt = &soldAt
	}
	if row.WarrantyExpiresAt.Valid {
		warrantyExpiresAt := row.WarrantyExpiresAt.Time
		unit.WarrantyExpiresAt = &warrantyExpiresAt
	}
	return unit
}

func isUniqueViolation(err error) bool {
	return storage.IsSQLState(err, "23505")
}

func isCheckViolation(err error) bool {
	return storage.IsSQLState(err, "23514")
}
