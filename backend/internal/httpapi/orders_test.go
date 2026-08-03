package httpapi_test

import (
	"context"
	"fmt"
	"net/http"
	"strings"
	"testing"

	"github.com/google/uuid"

	"github.com/kokkondaBhanuteja/sethu-care/internal/identity"
)

// seedSellableProductWithStock creates a sellable product (category, draft, image, marked
// sellable — reusing products_test.go's own helpers) and receives unitCount serial-numbered
// units for it, returning the product id. Every appliance-store slice C2 test needs one of
// these to have anything buyable.
func (env *testEnv) seedSellableProductWithStock(t *testing.T, adminToken, priceRupees string, unitCount int) string {
	t.Helper()
	categoryID := env.seedProductCategory(t)
	productID := env.createDraftProduct(t, adminToken, categoryID)
	env.addProductImage(t, adminToken, productID)

	serials := make([]string, unitCount)
	for index := range serials {
		serials[index] = "SN-" + uuid.NewString()[:8]
	}
	stockBody := `{"serial_numbers":["` + strings.Join(serials, `","`) + `"]}`
	if resp := env.do(t, http.MethodPost, "/ops/products/"+productID+"/stock", stockBody, adminToken); resp.code != http.StatusCreated {
		t.Fatalf("receive stock: got %d, want 201: %s", resp.code, resp.body)
	}

	body := fmt.Sprintf(`{"brand":"Whirlpool","model":"WM-%s","warranty_months":24,"list_price":%q,"description":"Front-load washing machine","is_sellable":true}`,
		uuid.NewString()[:8], priceRupees)
	if resp := env.do(t, http.MethodPatch, "/ops/products/"+productID, body, adminToken); resp.code != http.StatusOK {
		t.Fatalf("price product: got %d, want 200: %s", resp.code, resp.body)
	}
	return productID
}

// checkoutBody builds a single-line checkout request against addressID — REQUIRED since
// checkout closed the "no delivery address captured" gap (00037_order_delivery_address.sql);
// every caller below supplies one from env.seedCustomerAndAddress.
func checkoutBody(productID string, quantity int, addressID string) string {
	return fmt.Sprintf(`{"lines":[{"product_id":%q,"quantity":%d}],"delivery_address_id":%q}`, productID, quantity, addressID)
}

// ---------------------------------------------------------------------------
// 1. The happy path: checkout prices the cart, writes the order and its item, and returns a
// payment (falling back to the upi:// intent, since this harness wires no Razorpay client —
// see newServer). FAILS against code that reads the price back off the catalogue at fetch time
// rather than capturing it once at checkout, or that forgets to open a payment at all.
// ---------------------------------------------------------------------------
func TestCheckoutHappyPath(t *testing.T) {
	env := newServer(t)
	adminToken := env.staffToken(t, identity.RoleAdmin)
	productID := env.seedSellableProductWithStock(t, adminToken, "15999.00", 2)

	customer, customerAddress := env.seedCustomerAndAddress(t)
	customerToken := env.token(t, customer, identity.RoleCustomer)

	resp := env.do(t, http.MethodPost, "/orders/checkout", checkoutBody(productID, 2, customerAddress), customerToken)
	if resp.code != http.StatusCreated {
		t.Fatalf("checkout = %d, want 201: %s", resp.code, resp.body)
	}
	if resp.json["status"] != "PENDING" {
		t.Errorf("status = %v, want PENDING", resp.json["status"])
	}
	if got := resp.json["total_paise"]; got != float64(3199800) {
		t.Errorf("total_paise = %v, want 3199800 (2 x 1599900)", got)
	}
	orderID := mustString(t, resp.json, "id")

	lines := asArray(t, resp.json["lines"])
	if len(lines) != 1 {
		t.Fatalf("lines = %v, want exactly 1", lines)
	}
	line := asObject(t, lines[0])
	if line["product_model_id"] != productID {
		t.Errorf("line product_model_id = %v, want %s", line["product_model_id"], productID)
	}
	if got := line["unit_price_paise"]; got != float64(1599900) {
		t.Errorf("unit_price_paise = %v, want 1599900", got)
	}

	payment := asObject(t, resp.json["payment"])
	if payment["status"] != "PENDING" {
		t.Errorf("payment status = %v, want PENDING", payment["status"])
	}
	link, ok := payment["payment_link"].(string)
	if !ok || !strings.HasPrefix(link, "upi://pay?") || !strings.Contains(link, "am=31998.00") {
		t.Errorf("payment_link = %q, want a upi://pay intent for 31998.00", link)
	}

	// The order was written PRODUCT-kind, with a real order_item, and product_unit_id still
	// null — C2 checks stock, it does not claim a serial (that is C3's job).
	var kind, productUnitStillNull string
	if err := env.pool.QueryRow(context.Background(), "SELECT kind FROM orders WHERE id=$1", orderID).Scan(&kind); err != nil {
		t.Fatal(err)
	}
	if kind != "PRODUCT" {
		t.Errorf("orders.kind = %q, want PRODUCT", kind)
	}
	if err := env.pool.QueryRow(context.Background(),
		"SELECT COALESCE(product_unit_id::text, 'NULL') FROM order_items WHERE order_id=$1", orderID).
		Scan(&productUnitStillNull); err != nil {
		t.Fatal(err)
	}
	if productUnitStillNull != "NULL" {
		t.Errorf("order_items.product_unit_id = %q, want NULL (claiming a serial is C3)", productUnitStillNull)
	}
}

// ---------------------------------------------------------------------------
// 2. Prices are captured AT CHECKOUT and survive a later catalogue price change. FAILS against
// code that stores only product_model_id and re-derives the price from product_models when the
// order is read back — the exact bug the design doc calls out by name.
// ---------------------------------------------------------------------------
func TestCheckoutPriceSurvivesLaterCatalogueChange(t *testing.T) {
	env := newServer(t)
	adminToken := env.staffToken(t, identity.RoleAdmin)
	productID := env.seedSellableProductWithStock(t, adminToken, "10000.00", 1)

	customer, customerAddress := env.seedCustomerAndAddress(t)
	customerToken := env.token(t, customer, identity.RoleCustomer)

	resp := env.do(t, http.MethodPost, "/orders/checkout", checkoutBody(productID, 1, customerAddress), customerToken)
	if resp.code != http.StatusCreated {
		t.Fatalf("checkout = %d, want 201: %s", resp.code, resp.body)
	}
	orderID := mustString(t, resp.json, "id")
	if got := resp.json["total_paise"]; got != float64(1000000) {
		t.Fatalf("total_paise = %v, want 1000000", got)
	}

	// The catalogue price moves AFTER checkout.
	body := fmt.Sprintf(`{"brand":"Whirlpool","model":"WM-%s","warranty_months":24,"list_price":"99999.00","description":"price hike","is_sellable":true}`,
		uuid.NewString()[:8])
	if resp := env.do(t, http.MethodPatch, "/ops/products/"+productID, body, adminToken); resp.code != http.StatusOK {
		t.Fatalf("re-price product: got %d, want 200: %s", resp.code, resp.body)
	}

	after := env.do(t, http.MethodGet, "/orders/"+orderID, "", customerToken)
	if after.code != http.StatusOK {
		t.Fatalf("GET order = %d, want 200: %s", after.code, after.body)
	}
	if got := after.json["total_paise"]; got != float64(1000000) {
		t.Errorf("total_paise after re-price = %v, want the ORIGINAL 1000000, not the new list price", got)
	}
	lines := asArray(t, after.json["lines"])
	line := asObject(t, lines[0])
	if got := line["unit_price_paise"]; got != float64(1000000) {
		t.Errorf("line unit_price_paise after re-price = %v, want the ORIGINAL 1000000", got)
	}
}

// ---------------------------------------------------------------------------
// 3. Stock is CHECKED, not reserved — but checkout must still refuse a cart that already asks
// for more than exists. FAILS against code with no availability check at all (a 201 for a
// quantity no stock can satisfy).
// ---------------------------------------------------------------------------
func TestCheckoutRejectsWhenCartExceedsAvailableStock(t *testing.T) {
	env := newServer(t)
	adminToken := env.staffToken(t, identity.RoleAdmin)
	productID := env.seedSellableProductWithStock(t, adminToken, "5000.00", 1)

	customer, customerAddress := env.seedCustomerAndAddress(t)
	customerToken := env.token(t, customer, identity.RoleCustomer)

	resp := env.do(t, http.MethodPost, "/orders/checkout", checkoutBody(productID, 2, customerAddress), customerToken)
	if resp.code != http.StatusUnprocessableEntity {
		t.Fatalf("checkout over stock = %d, want 422: %s", resp.code, resp.body)
	}

	var orderCount int
	if err := env.pool.QueryRow(context.Background(), "SELECT count(*) FROM orders WHERE kind='PRODUCT'").Scan(&orderCount); err != nil {
		t.Fatal(err)
	}
	if orderCount != 0 {
		t.Errorf("orders after a refused checkout = %d, want 0 (nothing half-written)", orderCount)
	}
}

// ---------------------------------------------------------------------------
// 4. Only a customer may check out. FAILS against a handler missing
// roleMetadata(identity.RoleCustomer) — before the fix an admin or technician token (or none at
// all) would reach the handler instead of being refused.
// ---------------------------------------------------------------------------
func TestCheckoutRoleGuard(t *testing.T) {
	env := newServer(t)
	adminToken := env.staffToken(t, identity.RoleAdmin)
	productID := env.seedSellableProductWithStock(t, adminToken, "1000.00", 1)
	_, technicianToken := env.technicianWithToken(t)

	cases := []struct {
		name  string
		token string
		want  int
	}{
		{"no token", "", http.StatusUnauthorized},
		{"admin", adminToken, http.StatusForbidden},
		{"technician", technicianToken, http.StatusForbidden},
	}
	for _, testCase := range cases {
		t.Run(testCase.name, func(t *testing.T) {
			// The address need not be real: every case here is refused by the role gate before
			// the handler ever reads the body.
			resp := env.do(t, http.MethodPost, "/orders/checkout", checkoutBody(productID, 1, uuid.NewString()), testCase.token)
			if resp.code != testCase.want {
				t.Errorf("got %d, want %d: %s", resp.code, testCase.want, resp.body)
			}
		})
	}
}

// ---------------------------------------------------------------------------
// 5. A customer cannot check out (or, once placed, read) someone else's order. FAILS against a
// getOrder handler with no ownership check — before the fix a second customer's token would
// see the first customer's order (its total, its line items) rather than being refused.
// ---------------------------------------------------------------------------
func TestCustomerCannotViewSomeoneElsesOrder(t *testing.T) {
	env := newServer(t)
	adminToken := env.staffToken(t, identity.RoleAdmin)
	productID := env.seedSellableProductWithStock(t, adminToken, "2500.00", 1)

	owner, ownerAddress := env.seedCustomerAndAddress(t)
	ownerToken := env.token(t, owner, identity.RoleCustomer)
	resp := env.do(t, http.MethodPost, "/orders/checkout", checkoutBody(productID, 1, ownerAddress), ownerToken)
	if resp.code != http.StatusCreated {
		t.Fatalf("checkout = %d, want 201: %s", resp.code, resp.body)
	}
	orderID := mustString(t, resp.json, "id")

	// The owner can read it back.
	if r := env.do(t, http.MethodGet, "/orders/"+orderID, "", ownerToken); r.code != http.StatusOK {
		t.Errorf("owner GET = %d, want 200: %s", r.code, r.body)
	}

	// A different customer may not.
	stranger := env.customerToken(t)
	if r := env.do(t, http.MethodGet, "/orders/"+orderID, "", stranger); r.code != http.StatusForbidden {
		t.Errorf("stranger GET = %d, want 403: %s", r.code, r.body)
	}

	// An admin may.
	if r := env.do(t, http.MethodGet, "/orders/"+orderID, "", adminToken); r.code != http.StatusOK {
		t.Errorf("admin GET = %d, want 200: %s", r.code, r.body)
	}
}

// ---------------------------------------------------------------------------
// 6. C2 review, IMPORTANT 3: a cart of several DISTINCT products. FAILS against code that only
// ever exercised (or only ever worked for) a single line — e.g. an order.Service.Checkout that
// dropped everything past the first line, or a handler that built order_items in a way that could
// trip order_items_order_model_idx's UNIQUE(order_id, product_model_id) on two genuinely
// different products (which must never conflict — the index is scoped per product, not per order).
// ---------------------------------------------------------------------------
func TestCheckoutMultiLineCart(t *testing.T) {
	env := newServer(t)
	adminToken := env.staffToken(t, identity.RoleAdmin)
	washerID := env.seedSellableProductWithStock(t, adminToken, "15999.00", 2)
	fridgeID := env.seedSellableProductWithStock(t, adminToken, "31999.00", 1)

	customer, customerAddress := env.seedCustomerAndAddress(t)
	customerToken := env.token(t, customer, identity.RoleCustomer)

	body := fmt.Sprintf(`{"lines":[{"product_id":%q,"quantity":2},{"product_id":%q,"quantity":1}],"delivery_address_id":%q}`,
		washerID, fridgeID, customerAddress)
	resp := env.do(t, http.MethodPost, "/orders/checkout", body, customerToken)
	if resp.code != http.StatusCreated {
		t.Fatalf("checkout = %d, want 201: %s", resp.code, resp.body)
	}

	// 2 x 1599900 (washer) + 1 x 3199900 (fridge) = 6399700.
	if got := resp.json["total_paise"]; got != float64(6399700) {
		t.Errorf("total_paise = %v, want 6399700", got)
	}

	lines := asArray(t, resp.json["lines"])
	if len(lines) != 2 {
		t.Fatalf("lines = %v, want exactly 2", lines)
	}
	byProduct := map[string]map[string]any{}
	for _, raw := range lines {
		line := asObject(t, raw)
		byProduct[mustString(t, line, "product_model_id")] = line
	}
	washerLine, ok := byProduct[washerID]
	if !ok {
		t.Fatalf("no line for the washer (%s) in %v", washerID, lines)
	}
	if got := washerLine["quantity"]; got != float64(2) {
		t.Errorf("washer quantity = %v, want 2", got)
	}
	if got := washerLine["line_total_paise"]; got != float64(3199800) {
		t.Errorf("washer line_total_paise = %v, want 3199800 (2 x 1599900)", got)
	}
	fridgeLine, ok := byProduct[fridgeID]
	if !ok {
		t.Fatalf("no line for the fridge (%s) in %v", fridgeID, lines)
	}
	if got := fridgeLine["quantity"]; got != float64(1) {
		t.Errorf("fridge quantity = %v, want 1", got)
	}
	if got := fridgeLine["line_total_paise"]; got != float64(3199900) {
		t.Errorf("fridge line_total_paise = %v, want 3199900", got)
	}

	// Both order_items rows genuinely landed, one per distinct product — the UNIQUE index that
	// protects "no duplicate product in one order" must not have been mistaken for "one line per
	// order".
	orderID := mustString(t, resp.json, "id")
	var itemCount int
	if err := env.pool.QueryRow(context.Background(), "SELECT count(*) FROM order_items WHERE order_id=$1", orderID).Scan(&itemCount); err != nil {
		t.Fatal(err)
	}
	if itemCount != 2 {
		t.Errorf("order_items rows = %d, want 2", itemCount)
	}
}

// ---------------------------------------------------------------------------
// 7. C2 review, IMPORTANT 1: a replayed Idempotency-Key returns the ORIGINAL order rather than
// checking out a second time. FAILS against the pre-review code, which had no Idempotency-Key
// handling at all: two POSTs with the same key/body created two DIFFERENT orders (two different
// ids, two payment links) — exactly the double-order-on-retry bug this test exists to catch, the
// same class of bug slice 1 already fixed for POST /bookings.
// ---------------------------------------------------------------------------
func TestCheckoutIdempotencyKeyReplayReturnsOriginalOrder(t *testing.T) {
	env := newServer(t)
	adminToken := env.staffToken(t, identity.RoleAdmin)
	productID := env.seedSellableProductWithStock(t, adminToken, "9999.00", 5)

	customer, customerAddress := env.seedCustomerAndAddress(t)
	customerToken := env.token(t, customer, identity.RoleCustomer)

	body := checkoutBody(productID, 1, customerAddress)
	key := "checkout-" + uuid.NewString()

	first := doWithIdempotency(t, env, http.MethodPost, "/orders/checkout", body, customerToken, key)
	if first.code != http.StatusCreated {
		t.Fatalf("first checkout = %d, want 201: %s", first.code, first.body)
	}
	firstOrderID := mustString(t, first.json, "id")

	// The retry: SAME key, SAME body — a network-level retry or a double-tapped Checkout button.
	replay := doWithIdempotency(t, env, http.MethodPost, "/orders/checkout", body, customerToken, key)
	if replay.code != http.StatusCreated {
		t.Fatalf("replayed checkout = %d, want 201: %s", replay.code, replay.body)
	}
	replayOrderID := mustString(t, replay.json, "id")

	if replayOrderID != firstOrderID {
		t.Errorf("replayed checkout returned order %s, want the ORIGINAL %s", replayOrderID, firstOrderID)
	}

	var orderCount int
	if err := env.pool.QueryRow(context.Background(), "SELECT count(*) FROM orders WHERE customer_id=$1 AND kind='PRODUCT'", uuid.MustParse(customer)).
		Scan(&orderCount); err != nil {
		t.Fatal(err)
	}
	if orderCount != 1 {
		t.Fatalf("PRODUCT orders for this customer after a replayed checkout = %d, want exactly 1", orderCount)
	}

	// A genuinely DIFFERENT key is a genuinely different checkout — must NOT be deduped against
	// the first, or the header would be swallowing every checkout after the first forever.
	differentKey := doWithIdempotency(t, env, http.MethodPost, "/orders/checkout", body, customerToken, "checkout-"+uuid.NewString())
	if differentKey.code != http.StatusCreated {
		t.Fatalf("checkout with a different key = %d, want 201: %s", differentKey.code, differentKey.body)
	}
	if mustString(t, differentKey.json, "id") == firstOrderID {
		t.Errorf("a different Idempotency-Key returned the FIRST order — keys are not actually distinguishing requests")
	}
}
