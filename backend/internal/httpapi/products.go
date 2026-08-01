package httpapi

import (
	"context"
	"fmt"
	"log/slog"
	"net/http"

	"github.com/danielgtaylor/huma/v2"

	"github.com/kokkondaBhanuteja/sethu-care/internal/catalog"
	"github.com/kokkondaBhanuteja/sethu-care/internal/media"
)

// ProductHandler serves the customer-facing appliance store read (slice C1 — see
// docs/superpowers/specs/2026-08-01-appliance-store-design.md): browse and detail only. No
// cart, no checkout, no buy button — those are later slices. The admin write surface
// (create/edit/images/receive-stock) is AdminProductHandler in admin_products.go.
type ProductHandler struct {
	catalog *catalog.Catalog
	// cloudinary renders a stored public_id into a displayable url (CloudName() only — signing
	// and verification belong to the admin write path). Read lazily, at request time: some
	// harnesses (e.g. admin_test.go's adminAPI, and cmd/genopenapi) register this handler with a
	// nil Cloudinary because they never call it, so the constructor must not dereference it.
	cloudinary *media.Cloudinary
	log        *slog.Logger
}

func NewProductHandler(catalogService *catalog.Catalog, cloudinary *media.Cloudinary, log *slog.Logger) *ProductHandler {
	return &ProductHandler{catalog: catalogService, cloudinary: cloudinary, log: log}
}

func (handler *ProductHandler) RegisterHuma(api huma.API) {
	huma.Register(api, huma.Operation{
		OperationID: "listProducts", Method: http.MethodGet, Path: "/products",
		Summary: "Browse sellable appliances", Tags: []string{"Products"},
	}, handler.list)
	huma.Register(api, huma.Operation{
		OperationID: "getProduct", Method: http.MethodGet, Path: "/products/{id}",
		Summary: "Get a sellable appliance", Tags: []string{"Products"},
	}, handler.get)
}

// ---- DTOs -------------------------------------------------------------------------------

type productImageResponse struct {
	ID        string `json:"id"`
	URL       string `json:"url"`
	SortOrder int32  `json:"sort_order"`
}

// productResponse is deliberately silent on IsSellable/TotalUnits: every product this DTO can
// ever carry is already sellable (both reads it backs filter on that), and TotalUnits (how
// many units were ever received, sold or not) is an admin inventory figure a customer has no
// business seeing.
type productResponse struct {
	ID             string                 `json:"id"`
	CategoryID     string                 `json:"category_id"`
	Brand          string                 `json:"brand"`
	Model          string                 `json:"model"`
	WarrantyMonths int32                  `json:"warranty_months"`
	ListPricePaise int64                  `json:"list_price_paise"`
	ListPrice      string                 `json:"list_price" doc:"Rupees, e.g. \"15999.00\" — the SEND format, never for display."`
	Description    string                 `json:"description"`
	Images         []productImageResponse `json:"images"`
	InStock        bool                   `json:"in_stock"`
}

// cloudinaryImageURL derives the display url from the cloud name at render time, per the
// design's rule: a url bakes in a transformation and an account, both of which change, so only
// the public_id is ever stored (00031_product_catalogue_and_images.sql).
func cloudinaryImageURL(cloudName, publicID string) string {
	return fmt.Sprintf("https://res.cloudinary.com/%s/image/upload/%s", cloudName, publicID)
}

func toProductResponse(product catalog.ProductModel, cloudName string) productResponse {
	images := make([]productImageResponse, len(product.Images))
	for index, image := range product.Images {
		images[index] = productImageResponse{ID: image.ID.String(), URL: cloudinaryImageURL(cloudName, image.PublicID), SortOrder: image.SortOrder}
	}
	return productResponse{
		ID: product.ID.String(), CategoryID: product.CategoryID.String(), Brand: product.Brand, Model: product.Model,
		WarrantyMonths: product.WarrantyMonths, ListPricePaise: product.ListPrice.Paise(), ListPrice: product.ListPrice.Rupees(),
		Description: product.Description, Images: images, InStock: product.AvailableUnits > 0,
	}
}

// ---- reads --------------------------------------------------------------------------------

type listProductsOutput struct {
	Body struct {
		Products []productResponse `json:"products"`
	}
}

func (handler *ProductHandler) list(ctx context.Context, _ *struct{}) (*listProductsOutput, error) {
	products, err := handler.catalog.ListSellableProductModels(ctx)
	if err != nil {
		return nil, toHumaError(handler.log, err)
	}
	out := &listProductsOutput{}
	out.Body.Products = make([]productResponse, len(products))
	for index, product := range products {
		out.Body.Products[index] = toProductResponse(product, handler.cloudinary.CloudName())
	}
	return out, nil
}

type productIDInput struct {
	ID string `path:"id" format:"uuid" doc:"Product model id"`
}

type productOutput struct {
	Body productResponse
}

func (handler *ProductHandler) get(ctx context.Context, input *productIDInput) (*productOutput, error) {
	id, err := parseUUID(input.ID, "id")
	if err != nil {
		return nil, toHumaError(handler.log, err)
	}
	product, err := handler.catalog.GetSellableProductModel(ctx, id)
	if err != nil {
		return nil, toHumaError(handler.log, err)
	}
	return &productOutput{Body: toProductResponse(product, handler.cloudinary.CloudName())}, nil
}
