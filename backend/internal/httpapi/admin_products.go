package httpapi

import (
	"context"
	"log/slog"
	"net/http"
	"strconv"
	"time"

	"github.com/danielgtaylor/huma/v2"

	"github.com/kokkondaBhanuteja/sethu-care/internal/catalog"
	"github.com/kokkondaBhanuteja/sethu-care/internal/identity"
	"github.com/kokkondaBhanuteja/sethu-care/internal/media"
	"github.com/kokkondaBhanuteja/sethu-care/internal/money"
)

// AdminProductHandler is the ops console's appliance-store management surface (slice C1):
// create/edit a product, upload its photos, and receive serial-numbered stock. Every
// operation requires the ADMIN role — this is the console, not the storefront
// (ProductHandler, in products.go, is the public browse/detail read).
//
// The image upload flow MIRRORS internal/httpapi/photos.go's technician work-photo flow
// exactly, with admin role metadata standing in for the technician + booking-link scoping:
// sign() mints Cloudinary upload parameters scoped to a per-product folder, the admin's
// client PUTs the file straight to Cloudinary (the bytes never touch this server), and
// record() calls Cloudinary.VerifyUpload to prove the returned public_id/version pair really
// came from an upload signed with our credentials before it is trusted enough to store.
// Unlike photos.go, only the public_id is persisted — never a secure_url — so there is no
// separate "does this url belong to our cloud and name this public_id" check to duplicate:
// VerifyUpload alone is the full proof for a public_id, and the url is derived at render time
// (see products.go's cloudinaryImageURL).
//
// Every write here is audited: each handler reads the caller from userFromContext(ctx) and
// passes ITS id as the ActorID/actorID argument to the catalog call — never a field from the
// request body (none of the four request DTOs below carries one, and none ever should; a
// forgeable actor makes the trail worthless). internal/catalog/products.go records the actual
// audit_logs entry, inside the same transaction as the change.
type AdminProductHandler struct {
	catalog    *catalog.Catalog
	cloudinary *media.Cloudinary
	log        *slog.Logger
}

func NewAdminProductHandler(catalogService *catalog.Catalog, cloudinary *media.Cloudinary, log *slog.Logger) *AdminProductHandler {
	return &AdminProductHandler{catalog: catalogService, cloudinary: cloudinary, log: log}
}

func (handler *AdminProductHandler) RegisterHuma(api huma.API) {
	huma.Register(api, huma.Operation{
		OperationID: "opsCreateProduct", Method: http.MethodPost, Path: "/ops/products",
		Summary: "Create a product (draft, not yet sellable)", Tags: []string{"Products"}, DefaultStatus: http.StatusCreated,
		Security: bearerSecurity(), Metadata: roleMetadata(identity.RoleAdmin),
	}, handler.create)
	huma.Register(api, huma.Operation{
		OperationID: "opsListProducts", Method: http.MethodGet, Path: "/ops/products",
		Summary: "List every product, sellable or draft", Tags: []string{"Products"},
		Security: bearerSecurity(), Metadata: roleMetadata(identity.RoleAdmin),
	}, handler.list)
	huma.Register(api, huma.Operation{
		OperationID: "opsGetProduct", Method: http.MethodGet, Path: "/ops/products/{id}",
		Summary: "Get one product, sellable or draft", Tags: []string{"Products"},
		Security: bearerSecurity(), Metadata: roleMetadata(identity.RoleAdmin),
	}, handler.get)
	huma.Register(api, huma.Operation{
		OperationID: "opsUpdateProduct", Method: http.MethodPatch, Path: "/ops/products/{id}",
		Summary: "Edit a product, including marking it sellable", Tags: []string{"Products"},
		Security: bearerSecurity(), Metadata: roleMetadata(identity.RoleAdmin),
	}, handler.update)
	huma.Register(api, huma.Operation{
		OperationID: "opsSignProductImageUpload", Method: http.MethodPost, Path: "/ops/products/{id}/images/signature",
		Summary: "Sign a product image upload", Tags: []string{"Products"},
		Security: bearerSecurity(), Metadata: roleMetadata(identity.RoleAdmin),
	}, handler.signImageUpload)
	huma.Register(api, huma.Operation{
		OperationID: "opsRecordProductImage", Method: http.MethodPost, Path: "/ops/products/{id}/images",
		Summary: "Record an uploaded product image", Tags: []string{"Products"}, DefaultStatus: http.StatusCreated,
		Security: bearerSecurity(), Metadata: roleMetadata(identity.RoleAdmin),
	}, handler.recordImage)
	huma.Register(api, huma.Operation{
		OperationID: "opsReceiveStock", Method: http.MethodPost, Path: "/ops/products/{id}/stock",
		Summary: "Receive serial-numbered stock", Tags: []string{"Products"}, DefaultStatus: http.StatusCreated,
		Security: bearerSecurity(), Metadata: roleMetadata(identity.RoleAdmin),
	}, handler.receiveStock)
	huma.Register(api, huma.Operation{
		OperationID: "opsListStock", Method: http.MethodGet, Path: "/ops/products/{id}/stock",
		Summary: "List a product's units", Tags: []string{"Products"},
		Security: bearerSecurity(), Metadata: roleMetadata(identity.RoleAdmin),
	}, handler.listStock)
}

// ---- DTOs -------------------------------------------------------------------------------

// adminProductResponse carries everything ops needs to manage a product — including drafts,
// IsSellable, and both available and total unit counts — none of which the public
// productResponse (products.go) exposes.
type adminProductResponse struct {
	ID             string                 `json:"id"`
	CategoryID     string                 `json:"category_id"`
	Brand          string                 `json:"brand"`
	Model          string                 `json:"model"`
	WarrantyMonths int32                  `json:"warranty_months"`
	ListPricePaise int64                  `json:"list_price_paise"`
	ListPrice      string                 `json:"list_price" doc:"Rupees, e.g. \"15999.00\""`
	Description    string                 `json:"description"`
	IsSellable     bool                   `json:"is_sellable"`
	Images         []productImageResponse `json:"images"`
	AvailableUnits int32                  `json:"available_units"`
	TotalUnits     int32                  `json:"total_units"`
}

func toAdminProductResponse(product catalog.ProductModel, cloudName string) adminProductResponse {
	images := make([]productImageResponse, len(product.Images))
	for index, image := range product.Images {
		images[index] = productImageResponse{ID: image.ID.String(), URL: cloudinaryImageURL(cloudName, image.PublicID), SortOrder: image.SortOrder}
	}
	return adminProductResponse{
		ID: product.ID.String(), CategoryID: product.CategoryID.String(), Brand: product.Brand, Model: product.Model,
		WarrantyMonths: product.WarrantyMonths, ListPricePaise: product.ListPrice.Paise(), ListPrice: product.ListPrice.Rupees(),
		Description: product.Description, IsSellable: product.IsSellable, Images: images,
		AvailableUnits: int32(product.AvailableUnits), TotalUnits: int32(product.TotalUnits),
	}
}

// ---- create / list / get / update -------------------------------------------------------

type createProductRequest struct {
	CategoryID     string `json:"category_id"`
	Brand          string `json:"brand"`
	Model          string `json:"model"`
	WarrantyMonths int32  `json:"warranty_months"`
	ListPrice      string `json:"list_price" doc:"Rupees, e.g. \"15999\" or \"15999.00\""`
	Description    string `json:"description"`
}

type createProductInput struct {
	Body createProductRequest
}

type adminProductOutput struct {
	Body adminProductResponse
}

func (handler *AdminProductHandler) create(ctx context.Context, input *createProductInput) (*adminProductOutput, error) {
	caller, ok := userFromContext(ctx)
	if !ok {
		return nil, toHumaError(handler.log, &badRequestError{msg: "authentication required"})
	}
	if input.Body.Brand == "" || input.Body.Model == "" {
		return nil, toHumaError(handler.log, &badRequestError{msg: "brand and model are required"})
	}
	categoryID, err := parseUUID(input.Body.CategoryID, "category_id")
	if err != nil {
		return nil, toHumaError(handler.log, err)
	}
	price, err := money.FromRupees(input.Body.ListPrice)
	if err != nil {
		return nil, toHumaError(handler.log, &badRequestError{msg: "list_price must be rupees like \"15999\" or \"15999.00\""})
	}
	warrantyMonths := input.Body.WarrantyMonths
	if warrantyMonths <= 0 {
		warrantyMonths = 12
	}
	// ActorID is the caller's own id from the verified token — never accepted from the request
	// body (there is no such field on createProductRequest, and there must never be one: a
	// forgeable actor makes the audit trail worthless. Mirrors admin_booking_actions.go's
	// logCallAttempt.)
	product, err := handler.catalog.CreateProductModel(ctx, catalog.NewProductModel{
		CategoryID: categoryID, Brand: input.Body.Brand, Model: input.Body.Model,
		WarrantyMonths: warrantyMonths, ListPrice: price, Description: input.Body.Description,
		ActorID: caller.ID,
	})
	if err != nil {
		return nil, toHumaError(handler.log, err)
	}
	return &adminProductOutput{Body: toAdminProductResponse(product, handler.cloudinary.CloudName())}, nil
}

type listAdminProductsOutput struct {
	Body struct {
		Products []adminProductResponse `json:"products"`
	}
}

func (handler *AdminProductHandler) list(ctx context.Context, _ *struct{}) (*listAdminProductsOutput, error) {
	products, err := handler.catalog.ListProductModels(ctx)
	if err != nil {
		return nil, toHumaError(handler.log, err)
	}
	out := &listAdminProductsOutput{}
	out.Body.Products = make([]adminProductResponse, len(products))
	for index, product := range products {
		out.Body.Products[index] = toAdminProductResponse(product, handler.cloudinary.CloudName())
	}
	return out, nil
}

func (handler *AdminProductHandler) get(ctx context.Context, input *productIDInput) (*adminProductOutput, error) {
	id, err := parseUUID(input.ID, "id")
	if err != nil {
		return nil, toHumaError(handler.log, err)
	}
	product, err := handler.catalog.GetProductModel(ctx, id)
	if err != nil {
		return nil, toHumaError(handler.log, err)
	}
	return &adminProductOutput{Body: toAdminProductResponse(product, handler.cloudinary.CloudName())}, nil
}

type updateProductRequest struct {
	Brand          string `json:"brand"`
	Model          string `json:"model"`
	WarrantyMonths int32  `json:"warranty_months"`
	ListPrice      string `json:"list_price" doc:"Rupees, e.g. \"15999\" or \"15999.00\""`
	Description    string `json:"description"`
	// IsSellable flips the product live. Setting it true with no product_images row is
	// refused — see 00031_product_catalogue_and_images.sql's
	// product_models_sellable_requires_image trigger, translated by internal/catalog into
	// ErrProductRequiresImage and mapped to 422 here (classify, errors.go).
	IsSellable bool `json:"is_sellable"`
}

type updateProductInput struct {
	ID   string `path:"id" format:"uuid" doc:"Product model id"`
	Body updateProductRequest
}

func (handler *AdminProductHandler) update(ctx context.Context, input *updateProductInput) (*adminProductOutput, error) {
	caller, ok := userFromContext(ctx)
	if !ok {
		return nil, toHumaError(handler.log, &badRequestError{msg: "authentication required"})
	}
	id, err := parseUUID(input.ID, "id")
	if err != nil {
		return nil, toHumaError(handler.log, err)
	}
	if input.Body.Brand == "" || input.Body.Model == "" {
		return nil, toHumaError(handler.log, &badRequestError{msg: "brand and model are required"})
	}
	price, err := money.FromRupees(input.Body.ListPrice)
	if err != nil {
		return nil, toHumaError(handler.log, &badRequestError{msg: "list_price must be rupees like \"15999\" or \"15999.00\""})
	}
	warrantyMonths := input.Body.WarrantyMonths
	if warrantyMonths <= 0 {
		warrantyMonths = 12
	}
	product, err := handler.catalog.UpdateProductModel(ctx, id, catalog.ProductModelUpdate{
		Brand: input.Body.Brand, Model: input.Body.Model, WarrantyMonths: warrantyMonths,
		ListPrice: price, Description: input.Body.Description, IsSellable: input.Body.IsSellable,
		ActorID: caller.ID,
	})
	if err != nil {
		return nil, toHumaError(handler.log, err)
	}
	return &adminProductOutput{Body: toAdminProductResponse(product, handler.cloudinary.CloudName())}, nil
}

// ---- images: sign then record, exactly mirroring photos.go ------------------------------

type signProductImageInput struct {
	ID string `path:"id" format:"uuid" doc:"Product model id"`
}

type signProductImageOutput struct {
	Body signatureResponse
}

// signImageUpload mints Cloudinary upload parameters scoped to a per-product folder — the
// same shape as photos.go's sign, with the product model standing in for the booking. It
// checks the product exists first so an admin gets a clean 404 rather than a signature for
// nothing.
func (handler *AdminProductHandler) signImageUpload(ctx context.Context, input *signProductImageInput) (*signProductImageOutput, error) {
	productID, err := parseUUID(input.ID, "id")
	if err != nil {
		return nil, toHumaError(handler.log, err)
	}
	if !handler.cloudinary.Configured() {
		return nil, huma.Error503ServiceUnavailable("image uploads are not configured")
	}
	if _, err := handler.catalog.GetProductModel(ctx, productID); err != nil {
		return nil, toHumaError(handler.log, err)
	}

	timestamp := time.Now().Unix()
	folder := "sethu-care/products/" + productID.String()
	signature := handler.cloudinary.Sign(map[string]string{
		"folder":    folder,
		"timestamp": strconv.FormatInt(timestamp, 10),
	})
	return &signProductImageOutput{Body: signatureResponse{
		CloudName: handler.cloudinary.CloudName(),
		APIKey:    handler.cloudinary.APIKey(),
		Timestamp: timestamp,
		Folder:    folder,
		Signature: signature,
	}}, nil
}

type recordProductImageRequest struct {
	PublicID  string `json:"public_id"`
	Version   string `json:"version"`
	Signature string `json:"signature"`
}

type recordProductImageInput struct {
	ID   string `path:"id" format:"uuid" doc:"Product model id"`
	Body recordProductImageRequest
}

type recordProductImageOutput struct {
	Body productImageResponse
}

// recordImage stores an uploaded image AFTER verifying the signature Cloudinary returned
// really proves an upload to our account — exactly photos.go's record, minus the extra
// secure_url/host check that flow needs: that check exists there because a full url is
// stored and must be pinned to the signed public_id; here only the public_id itself is ever
// stored, and VerifyUpload's signature check is already the complete proof for it.
func (handler *AdminProductHandler) recordImage(ctx context.Context, input *recordProductImageInput) (*recordProductImageOutput, error) {
	caller, ok := userFromContext(ctx)
	if !ok {
		return nil, toHumaError(handler.log, &badRequestError{msg: "authentication required"})
	}
	productID, err := parseUUID(input.ID, "id")
	if err != nil {
		return nil, toHumaError(handler.log, err)
	}
	if input.Body.PublicID == "" {
		return nil, toHumaError(handler.log, &badRequestError{msg: "public_id is required"})
	}
	if !handler.cloudinary.VerifyUpload(input.Body.PublicID, input.Body.Version, input.Body.Signature) {
		return nil, toHumaError(handler.log, &badRequestError{msg: "could not verify the upload signature"})
	}
	image, err := handler.catalog.AddProductImage(ctx, productID, input.Body.PublicID, caller.ID)
	if err != nil {
		return nil, toHumaError(handler.log, err)
	}
	return &recordProductImageOutput{Body: productImageResponse{
		ID: image.ID.String(), URL: cloudinaryImageURL(handler.cloudinary.CloudName(), image.PublicID), SortOrder: image.SortOrder,
	}}, nil
}

// ---- stock ------------------------------------------------------------------------------

type receiveStockRequest struct {
	SerialNumbers []string `json:"serial_numbers"`
}

type receiveStockInput struct {
	ID   string `path:"id" format:"uuid" doc:"Product model id"`
	Body receiveStockRequest
}

type stockUnitResponse struct {
	ID                string `json:"id"`
	SerialNumber      string `json:"serial_number"`
	Sold              bool   `json:"sold"`
	OwnerUserID       string `json:"owner_user_id,omitempty"`
	SoldAt            string `json:"sold_at,omitempty"`
	WarrantyExpiresAt string `json:"warranty_expires_at,omitempty"`
}

func toStockUnitResponse(unit catalog.ProductUnit) stockUnitResponse {
	response := stockUnitResponse{ID: unit.ID.String(), SerialNumber: unit.SerialNumber, Sold: unit.SoldAt != nil}
	if unit.OwnerUserID != nil {
		response.OwnerUserID = unit.OwnerUserID.String()
	}
	if unit.SoldAt != nil {
		response.SoldAt = unit.SoldAt.Format(time.RFC3339)
	}
	if unit.WarrantyExpiresAt != nil {
		response.WarrantyExpiresAt = unit.WarrantyExpiresAt.Format(time.RFC3339)
	}
	return response
}

type receiveStockOutput struct {
	Body struct {
		Units []stockUnitResponse `json:"units"`
	}
}

// receiveStock adds unsold, unowned units to a product's inventory. This is what makes the
// product buyable once checkout ships (C2) — availability is derived by counting these rows
// with sold_at IS NULL, never a column this (or any other) handler increments.
func (handler *AdminProductHandler) receiveStock(ctx context.Context, input *receiveStockInput) (*receiveStockOutput, error) {
	caller, ok := userFromContext(ctx)
	if !ok {
		return nil, toHumaError(handler.log, &badRequestError{msg: "authentication required"})
	}
	productID, err := parseUUID(input.ID, "id")
	if err != nil {
		return nil, toHumaError(handler.log, err)
	}
	if len(input.Body.SerialNumbers) == 0 {
		return nil, toHumaError(handler.log, &badRequestError{msg: "at least one serial number is required"})
	}
	for _, serial := range input.Body.SerialNumbers {
		if serial == "" {
			return nil, toHumaError(handler.log, &badRequestError{msg: "serial numbers must not be blank"})
		}
	}
	units, err := handler.catalog.ReceiveStock(ctx, productID, input.Body.SerialNumbers, caller.ID)
	if err != nil {
		return nil, toHumaError(handler.log, err)
	}
	out := &receiveStockOutput{}
	out.Body.Units = make([]stockUnitResponse, len(units))
	for index, unit := range units {
		out.Body.Units[index] = toStockUnitResponse(unit)
	}
	return out, nil
}

type listStockOutput struct {
	Body struct {
		Units []stockUnitResponse `json:"units"`
	}
}

func (handler *AdminProductHandler) listStock(ctx context.Context, input *productIDInput) (*listStockOutput, error) {
	productID, err := parseUUID(input.ID, "id")
	if err != nil {
		return nil, toHumaError(handler.log, err)
	}
	units, err := handler.catalog.ListStock(ctx, productID)
	if err != nil {
		return nil, toHumaError(handler.log, err)
	}
	out := &listStockOutput{}
	out.Body.Units = make([]stockUnitResponse, len(units))
	for index, unit := range units {
		out.Body.Units[index] = toStockUnitResponse(unit)
	}
	return out, nil
}
