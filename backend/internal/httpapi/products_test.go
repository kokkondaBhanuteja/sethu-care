package httpapi_test

import (
	"context"
	"encoding/json"
	"net/http"
	"testing"

	"github.com/google/uuid"

	"github.com/kokkondaBhanuteja/sethu-care/internal/identity"
	"github.com/kokkondaBhanuteja/sethu-care/internal/media"
)

// seedProductCategory seeds a bare category row (product_models.category_id is NOT NULL) and
// returns its id — products do not need a service, so this skips seedService's variant.
func (env *testEnv) seedProductCategory(t *testing.T) string {
	t.Helper()
	id := uuid.New()
	env.exec(t, "INSERT INTO categories (id, name, slug) VALUES ($1, 'Appliances', $2)", id, "appliances-"+id.String()[:8])
	return id.String()
}

// createDraftProduct creates a product model via the admin API and returns its id. It is not
// yet sellable — nothing has uploaded an image for it.
func (env *testEnv) createDraftProduct(t *testing.T, adminToken, categoryID string) string {
	t.Helper()
	body := `{"category_id":"` + categoryID + `","brand":"Whirlpool","model":"WM-` + uuid.NewString()[:8] +
		`","warranty_months":24,"list_price":"15999.00","description":"Front-load washing machine"}`
	resp := env.do(t, http.MethodPost, "/ops/products", body, adminToken)
	if resp.code != http.StatusCreated {
		t.Fatalf("create product: got %d, want 201: %s", resp.code, resp.body)
	}
	return mustString(t, resp.json, "id")
}

// addProductImage runs the FULL sign -> Cloudinary-shaped-signature -> record flow against a
// real product, using the same democloud/demokey/demosecret credentials newServer wires
// (media.NewCloudinary("democloud", "demokey", "demosecret")), so the signature is genuinely
// verifiable rather than faked in the test.
func (env *testEnv) addProductImage(t *testing.T, adminToken, productID string) {
	t.Helper()
	signResp := env.do(t, http.MethodPost, "/ops/products/"+productID+"/images/signature", "", adminToken)
	if signResp.code != http.StatusOK {
		t.Fatalf("sign image upload: got %d, want 200: %s", signResp.code, signResp.body)
	}

	// A real Cloudinary upload would return a fresh public_id/version and sign them with the
	// SAME account secret this server holds — reproduce that here rather than the request
	// signature, which covers folder/timestamp, not public_id/version (see photos.go/VerifyUpload).
	cloudinary := media.NewCloudinary("democloud", "demokey", "demosecret")
	publicID := "sethu-care/products/" + productID + "/photo-" + uuid.NewString()[:8]
	version := "1700000000"
	signature := cloudinary.Sign(map[string]string{"public_id": publicID, "version": version})

	recordBody := `{"public_id":"` + publicID + `","version":"` + version + `","signature":"` + signature + `"}`
	recordResp := env.do(t, http.MethodPost, "/ops/products/"+productID+"/images", recordBody, adminToken)
	if recordResp.code != http.StatusCreated {
		t.Fatalf("record image: got %d, want 201: %s", recordResp.code, recordResp.body)
	}
}

func (env *testEnv) markProductSellable(t *testing.T, adminToken, productID string) {
	t.Helper()
	body := `{"brand":"Whirlpool","model":"WM-updated-` + uuid.NewString()[:8] +
		`","warranty_months":24,"list_price":"15999.00","description":"Front-load washing machine","is_sellable":true}`
	resp := env.do(t, http.MethodPatch, "/ops/products/"+productID, body, adminToken)
	if resp.code != http.StatusOK {
		t.Fatalf("mark sellable: got %d, want 200: %s", resp.code, resp.body)
	}
}

// ---------------------------------------------------------------------------
// 1. Non-admins cannot write to the product catalogue.
//
// This test FAILS against code that forgot roleMetadata(identity.RoleAdmin) on any of the
// three admin write operations — before the fix, a customer or technician token (or none at
// all) would reach the handler and get a 200/201 instead of 401/403.
// ---------------------------------------------------------------------------
func TestProductNonAdminCannotWrite(t *testing.T) {
	env := newServer(t)
	categoryID := env.seedProductCategory(t)
	adminToken := env.staffToken(t, identity.RoleAdmin)
	productID := env.createDraftProduct(t, adminToken, categoryID)

	customerToken := env.customerToken(t)
	_, technicianToken := env.technicianWithToken(t)

	createBody := `{"category_id":"` + categoryID + `","brand":"Sony","model":"TV-1","warranty_months":12,"list_price":"9999.00"}`
	stockBody := `{"serial_numbers":["SN-` + uuid.NewString()[:8] + `"]}`

	cases := []struct {
		name   string
		method string
		path   string
		body   string
		token  string
		want   int
	}{
		{"create, no token", http.MethodPost, "/ops/products", createBody, "", http.StatusUnauthorized},
		{"create, customer", http.MethodPost, "/ops/products", createBody, customerToken, http.StatusForbidden},
		{"create, technician", http.MethodPost, "/ops/products", createBody, technicianToken, http.StatusForbidden},
		{"sign image, customer", http.MethodPost, "/ops/products/" + productID + "/images/signature", "", customerToken, http.StatusForbidden},
		{"receive stock, customer", http.MethodPost, "/ops/products/" + productID + "/stock", stockBody, customerToken, http.StatusForbidden},
		{"receive stock, technician", http.MethodPost, "/ops/products/" + productID + "/stock", stockBody, technicianToken, http.StatusForbidden},
		{"receive stock, no token", http.MethodPost, "/ops/products/" + productID + "/stock", stockBody, "", http.StatusUnauthorized},
	}
	for _, testCase := range cases {
		t.Run(testCase.name, func(t *testing.T) {
			resp := env.do(t, testCase.method, testCase.path, testCase.body, testCase.token)
			if resp.code != testCase.want {
				t.Errorf("got %d, want %d: %s", resp.code, testCase.want, resp.body)
			}
		})
	}
}

// ---------------------------------------------------------------------------
// 2. A product cannot be marked sellable with no image; it can once one exists.
//
// FAILS against code that omits the product_models_sellable_requires_image trigger (or maps
// its check_violation to the wrong status): before the fix, the first PATCH below would
// either succeed (silently shipping a blank card) or 500 instead of 422.
// ---------------------------------------------------------------------------
func TestProductRequiresImageToBeSellable(t *testing.T) {
	env := newServer(t)
	categoryID := env.seedProductCategory(t)
	adminToken := env.staffToken(t, identity.RoleAdmin)
	productID := env.createDraftProduct(t, adminToken, categoryID)

	// No image yet: refused.
	body := `{"brand":"Whirlpool","model":"WM-x","warranty_months":24,"list_price":"15999.00","description":"d","is_sellable":true}`
	resp := env.do(t, http.MethodPatch, "/ops/products/"+productID, body, adminToken)
	if resp.code != http.StatusUnprocessableEntity {
		t.Fatalf("sellable with no image: got %d, want 422: %s", resp.code, resp.body)
	}

	env.addProductImage(t, adminToken, productID)

	// Now it has an image: the identical request succeeds.
	env.markProductSellable(t, adminToken, productID)

	getResp := env.do(t, http.MethodGet, "/ops/products/"+productID, "", adminToken)
	if getResp.code != http.StatusOK {
		t.Fatalf("get product: got %d: %s", getResp.code, getResp.body)
	}
	sellable, ok := getResp.json["is_sellable"].(bool)
	if !ok || !sellable {
		t.Errorf("is_sellable = %v (ok=%v), want true once an image exists", getResp.json["is_sellable"], ok)
	}
}

// ---------------------------------------------------------------------------
// 3. VerifyUpload genuinely rejects a public_id this account never signed.
//
// FAILS against code that skips VerifyUpload (or verifies against the wrong secret): before
// the fix, a signature computed with a DIFFERENT account's secret — exactly what an attacker
// who never uploaded anything to OUR Cloudinary account would submit — would be accepted.
// ---------------------------------------------------------------------------
func TestProductImageRejectsForgedSignature(t *testing.T) {
	env := newServer(t)
	categoryID := env.seedProductCategory(t)
	adminToken := env.staffToken(t, identity.RoleAdmin)
	productID := env.createDraftProduct(t, adminToken, categoryID)

	forger := media.NewCloudinary("democloud", "demokey", "not-our-secret")
	publicID := "sethu-care/products/" + productID + "/forged"
	version := "1700000000"
	forgedSignature := forger.Sign(map[string]string{"public_id": publicID, "version": version})

	recordBody := `{"public_id":"` + publicID + `","version":"` + version + `","signature":"` + forgedSignature + `"}`
	resp := env.do(t, http.MethodPost, "/ops/products/"+productID+"/images", recordBody, adminToken)
	if resp.code != http.StatusBadRequest {
		t.Fatalf("forged signature: got %d, want 400: %s", resp.code, resp.body)
	}

	// The genuine flow (used elsewhere in this file) with the correct secret does succeed —
	// pinning that the rejection above is about the signature, not some other break.
	env.addProductImage(t, adminToken, productID)
}

// ---------------------------------------------------------------------------
// 4. Availability is DERIVED from unsold units, live — never a stored counter.
//
// This receives stock over the API, then reaches past the API to flip one unit's sold_at
// directly (selling itself is a later slice, C3 — there is no endpoint yet), and asserts the
// available count drops with NO other write anywhere. It also deletes a unit outright and
// asserts availability drops again — proving the number is recomputed by counting rows, not
// read back from a column this test never touched.
//
// FAILS against code that introduces a stock_count column (or any cache) instead of counting
// product_units live: flipping sold_at directly, with nothing re-deriving a cached count,
// would leave a stale number until a different write refreshed it.
// ---------------------------------------------------------------------------
func TestProductAvailabilityIsDerivedFromUnsoldUnits(t *testing.T) {
	env := newServer(t)
	categoryID := env.seedProductCategory(t)
	adminToken := env.staffToken(t, identity.RoleAdmin)
	productID := env.createDraftProduct(t, adminToken, categoryID)
	env.addProductImage(t, adminToken, productID)
	env.markProductSellable(t, adminToken, productID)

	serials := []string{"SN-" + uuid.NewString()[:8], "SN-" + uuid.NewString()[:8], "SN-" + uuid.NewString()[:8]}
	stockBody, err := json.Marshal(map[string][]string{"serial_numbers": serials})
	if err != nil {
		t.Fatalf("marshal stock body: %v", err)
	}
	stockResp := env.do(t, http.MethodPost, "/ops/products/"+productID+"/stock", string(stockBody), adminToken)
	if stockResp.code != http.StatusCreated {
		t.Fatalf("receive stock: got %d, want 201: %s", stockResp.code, stockResp.body)
	}

	assertAvailable := func(want float64) {
		t.Helper()
		getResp := env.do(t, http.MethodGet, "/ops/products/"+productID, "", adminToken)
		if getResp.code != http.StatusOK {
			t.Fatalf("get product: got %d: %s", getResp.code, getResp.body)
		}
		got, ok := getResp.json["available_units"].(float64)
		if !ok || got != want {
			t.Errorf("available_units = %v (ok=%v), want %v", got, ok, want)
		}
	}
	assertAvailable(3)

	// Reach PAST the API and sell one unit directly — there is no sell endpoint in this
	// slice (C3), but the availability read must still reflect it correctly, because it is
	// derived from product_units, not cached anywhere.
	buyerID := uuid.New()
	env.exec(t, "INSERT INTO users (id, phone, name, role) VALUES ($1, $2, 'Buyer', 'CUSTOMER')", buyerID, "+9195"+buyerID.String()[:8])
	env.exec(t, `UPDATE product_units SET sold_at = now(), owner_user_id = $1, warranty_expires_at = now() + interval '24 months'
	             WHERE product_model_id = $2 AND serial_number = $3`, buyerID, productID, serials[0])
	assertAvailable(2)

	// Remove an (unsold) unit entirely and confirm availability drops again — reinforcing
	// that the number comes from counting rows, not from any decrement anyone performed.
	env.exec(t, `DELETE FROM product_units WHERE product_model_id = $1 AND serial_number = $2`, productID, serials[1])
	assertAvailable(1)

	// And a raw count against the table (bypassing the DTO and the HTTP layer entirely) agrees
	// — there is no column anywhere else that could disagree with it.
	row := env.pool.QueryRow(context.Background(),
		`SELECT count(*) FROM product_units WHERE product_model_id = $1 AND sold_at IS NULL`, productID)
	var count int
	if err := row.Scan(&count); err != nil {
		t.Fatalf("scanning raw unsold count: %v", err)
	}
	if count != 1 {
		t.Errorf("raw unsold count = %d, want 1", count)
	}
}

// ---------------------------------------------------------------------------
// 5. The customer browse read shows only is_sellable products — a draft is invisible both
// from the list and by direct id.
//
// FAILS against code that lists every product_models row (or omits the is_sellable filter):
// before the fix, the draft product below would appear in GET /products or be fetchable by
// id, exposing a product the admin has not finished setting up (no price/description review,
// still mid-photo-upload) to every customer.
// ---------------------------------------------------------------------------
func TestProductBrowseShowsOnlySellableProducts(t *testing.T) {
	env := newServer(t)
	categoryID := env.seedProductCategory(t)
	adminToken := env.staffToken(t, identity.RoleAdmin)

	sellableID := env.createDraftProduct(t, adminToken, categoryID)
	env.addProductImage(t, adminToken, sellableID)
	env.markProductSellable(t, adminToken, sellableID)

	draftID := env.createDraftProduct(t, adminToken, categoryID)
	env.addProductImage(t, adminToken, draftID) // has an image, but never flipped sellable

	listResp := env.do(t, http.MethodGet, "/products", "", "")
	if listResp.code != http.StatusOK {
		t.Fatalf("list products: got %d: %s", listResp.code, listResp.body)
	}
	products := asArray(t, listResp.json["products"])
	seen := map[string]bool{}
	for _, entry := range products {
		seen[mustString(t, asObject(t, entry), "id")] = true
	}
	if !seen[sellableID] {
		t.Errorf("sellable product %s missing from public browse", sellableID)
	}
	if seen[draftID] {
		t.Errorf("draft product %s must NOT appear in public browse", draftID)
	}

	sellableGet := env.do(t, http.MethodGet, "/products/"+sellableID, "", "")
	if sellableGet.code != http.StatusOK {
		t.Errorf("get sellable product: got %d, want 200: %s", sellableGet.code, sellableGet.body)
	}
	draftGet := env.do(t, http.MethodGet, "/products/"+draftID, "", "")
	if draftGet.code != http.StatusNotFound {
		t.Errorf("get draft product: got %d, want 404: %s", draftGet.code, draftGet.body)
	}
}
