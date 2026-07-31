package httpapi_test

import (
	"encoding/json"
	"fmt"
	"net/http"
	"testing"

	"github.com/google/uuid"

	"github.com/kokkondaBhanuteja/sethu-care/internal/identity"
)

// A technician deposits the cash they collected for a booking; the admin reconciliation then
// shows the debt cleared. Guards: only the holding technician, only once, only real custody.
func TestCashDepositAndReconciliation(t *testing.T) {
	env := newServer(t)
	adminToken := env.staffToken(t, identity.RoleAdmin)

	customer, address := env.seedCustomerAndAddress(t)
	orderID := uuid.New()
	env.exec(t, "INSERT INTO orders (id, customer_id) VALUES ($1, $2)", orderID, uuid.MustParse(customer))
	bookingID := uuid.New()
	env.exec(t, "INSERT INTO bookings (id, order_id, customer_id, address_id, state, quoted_total_paise) VALUES ($1, $2, $3, $4, 'COMPLETED', 80000)",
		bookingID, orderID, uuid.MustParse(customer), uuid.MustParse(address))

	technicianID := uuid.New()
	env.exec(t, "INSERT INTO users (id, phone, name, role) VALUES ($1, $2, 'Asha', 'TECHNICIAN')", technicianID, "+9191"+technicianID.String()[:8])
	env.exec(t, "INSERT INTO technicians (user_id, city) VALUES ($1, 'Bengaluru')", technicianID)
	technicianToken := env.token(t, technicianID.String(), identity.RoleTechnician)

	// The technician collected ₹800 cash for the booking (a CASH_CUSTODY entry).
	env.exec(t, `INSERT INTO ledger_entries (kind, amount_paise, booking_id, technician_id, method, memo)
		VALUES ('CASH_CUSTODY', 80000, $1, $2, 'CASH', 'collected')`, bookingID, technicianID)

	// A different technician cannot deposit this cash -> 403.
	otherTech := uuid.New()
	env.exec(t, "INSERT INTO users (id, phone, name, role) VALUES ($1, $2, 'Bhanu', 'TECHNICIAN')", otherTech, "+9192"+otherTech.String()[:8])
	env.exec(t, "INSERT INTO technicians (user_id, city) VALUES ($1, 'Bengaluru')", otherTech)
	otherToken := env.token(t, otherTech.String(), identity.RoleTechnician)
	if r := env.do(t, http.MethodPost, "/me/cash/deposit", fmt.Sprintf(`{"booking_id":%q}`, bookingID), otherToken); r.code != http.StatusForbidden {
		t.Errorf("other technician deposit = %d, want 403", r.code)
	}

	// Before the deposit, the holder owes ₹800 in the reconciliation.
	recon := env.do(t, http.MethodGet, "/ops/cash-reconciliation", "", adminToken)
	if recon.code != http.StatusOK {
		t.Fatalf("GET reconciliation = %d, want 200", recon.code)
	}
	if outstanding := outstandingFor(t, recon, technicianID.String()); outstanding != "800.00" {
		t.Errorf("outstanding before deposit = %q, want 800.00", outstanding)
	}

	// The holding technician deposits -> 201.
	if r := env.do(t, http.MethodPost, "/me/cash/deposit", fmt.Sprintf(`{"booking_id":%q}`, bookingID), technicianToken); r.code != http.StatusCreated {
		t.Fatalf("deposit = %d, want 201; body=%s", r.code, r.body)
	}
	// Depositing again -> 409.
	if r := env.do(t, http.MethodPost, "/me/cash/deposit", fmt.Sprintf(`{"booking_id":%q}`, bookingID), technicianToken); r.code != http.StatusConflict {
		t.Errorf("second deposit = %d, want 409", r.code)
	}

	// After the deposit the technician has cleared their debt — no longer in reconciliation.
	recon = env.do(t, http.MethodGet, "/ops/cash-reconciliation", "", adminToken)
	if outstanding := outstandingFor(t, recon, technicianID.String()); outstanding != "" {
		t.Errorf("outstanding after deposit = %q, want gone (debt cleared)", outstanding)
	}

	// Depositing for a booking with no cash custody -> 422.
	otherOrderID := uuid.New()
	env.exec(t, "INSERT INTO orders (id, customer_id) VALUES ($1, $2)", otherOrderID, uuid.MustParse(customer))
	noCustody := uuid.New()
	env.exec(t, "INSERT INTO bookings (id, order_id, customer_id, address_id, state) VALUES ($1, $2, $3, $4, 'COMPLETED')",
		noCustody, otherOrderID, uuid.MustParse(customer), uuid.MustParse(address))
	if r := env.do(t, http.MethodPost, "/me/cash/deposit", fmt.Sprintf(`{"booking_id":%q}`, noCustody), technicianToken); r.code != http.StatusUnprocessableEntity {
		t.Errorf("deposit with no custody = %d, want 422", r.code)
	}
}

// A balance with no history is not accountable. A technician hands over cash, the number does not
// move until an admin gets to it, and they cannot tell "not yet recorded" from "not recorded at
// all" - nor prove tomorrow what they already paid. That is the dispute the cash-custody exit
// criterion exists to prevent, reproduced inside the app.
func TestMyCashListsRecentDeposits(t *testing.T) {
	env := newServer(t)
	technicianID, technicianToken := env.technicianWithToken(t)
	bookingID := env.completedCashBooking(t, technicianID)

	if response := env.do(t, http.MethodPost, "/me/cash/deposit",
		fmt.Sprintf(`{"booking_id":%q}`, bookingID), technicianToken); response.code != http.StatusCreated {
		t.Fatalf("deposit = %d, want 201", response.code)
	}

	response := env.do(t, http.MethodGet, "/me/cash", "", technicianToken)
	if response.code != http.StatusOK {
		t.Fatalf("GET /me/cash = %d, want 200", response.code)
	}
	var body struct {
		Outstanding    string `json:"outstanding"`
		RecentDeposits []struct {
			BookingID   string `json:"booking_id"`
			Amount      string `json:"amount"`
			DepositedAt string `json:"deposited_at"`
		} `json:"recent_deposits"`
	}
	if err := json.Unmarshal([]byte(response.body), &body); err != nil {
		t.Fatalf("decoding cash: %v", err)
	}
	if len(body.RecentDeposits) != 1 {
		t.Fatalf("recent_deposits length = %d, want 1", len(body.RecentDeposits))
	}
	if body.RecentDeposits[0].BookingID != bookingID {
		t.Errorf("deposit booking = %q, want %q", body.RecentDeposits[0].BookingID, bookingID)
	}
	if body.RecentDeposits[0].DepositedAt == "" {
		t.Error("deposited_at is empty; a clearing with no timestamp proves nothing")
	}
}

// GET /me/cash must show WHO cleared a deposit when the schema actually knows THIRD-PARTY
// confirmation happened — an admin who accepted cash at the counter — and must show nothing for
// the two cases where it does not: no actor recorded at all, and a SELF-deposit, where the
// technician is the actor but confirmed nothing to anyone. Reverting the received_by_name
// plumbing (the JOIN, the CashDeposit field, or the handler wiring) leaves the field always
// empty, failing the admin-cleared assertion; substituting "system"/"admin" for a NULL actor
// fails the second; and REMOVING the self-deposit suppression (the
// `actor_user_id = technician_id` CASE in ListTechnicianDeposits) would make a technician's own
// deposit show their own name — failing the third assertion specifically, since without the
// suppression the query would fall through to the COALESCE(receiver.name, empty-string) branch
// and return the technician's own name (not empty), because self-deposit DOES populate
// actor_user_id.
func TestMyCashShowsReceivedByNameOnlyForAThirdPartyActor(t *testing.T) {
	env := newServer(t)
	adminToken := env.staffToken(t, identity.RoleAdmin)
	adminID := adminIDFromToken(t, env, adminToken)
	env.exec(t, "UPDATE users SET name = 'Priya Admin' WHERE id = $1", adminID)

	technicianID, technicianToken := env.technicianWithToken(t)

	// Booking A: an admin accepts the cash at the counter — a real THIRD-PARTY actor is recorded.
	adminClearedBooking := env.completedCashBooking(t, technicianID)
	if resp := env.do(t, http.MethodPost, "/ops/bookings/"+adminClearedBooking+"/cash-deposit", "", adminToken); resp.code != http.StatusOK {
		t.Fatalf("deposit-on-behalf = %d: %s", resp.code, resp.body)
	}

	// Booking B: a CASH_DEPOSIT row with no actor at all — legacy data from before this column
	// existed, or any row nothing ever wrote an actor for. Written directly, since RecordDeposit
	// and DepositOnBehalf both always populate the column now.
	noActorBooking := env.completedCashBooking(t, technicianID)
	env.exec(t, `INSERT INTO ledger_entries (kind, amount_paise, booking_id, technician_id, method, memo)
		VALUES ('CASH_DEPOSIT', 80000, $1, $2, 'CASH', 'legacy deposit, no actor recorded')`,
		uuid.MustParse(noActorBooking), technicianID)

	// Booking C: the technician deposits their OWN cash — actor_user_id IS populated (equals the
	// technician), but there is no second party to have confirmed receipt.
	selfDepositBooking := env.completedCashBooking(t, technicianID)
	if resp := env.do(t, http.MethodPost, "/me/cash/deposit",
		fmt.Sprintf(`{"booking_id":%q}`, selfDepositBooking), technicianToken); resp.code != http.StatusCreated {
		t.Fatalf("self-deposit = %d: %s", resp.code, resp.body)
	}

	response := env.do(t, http.MethodGet, "/me/cash", "", technicianToken)
	if response.code != http.StatusOK {
		t.Fatalf("GET /me/cash = %d, want 200", response.code)
	}
	var body struct {
		RecentDeposits []struct {
			BookingID      string `json:"booking_id"`
			ReceivedByName string `json:"received_by_name"`
		} `json:"recent_deposits"`
	}
	if err := json.Unmarshal([]byte(response.body), &body); err != nil {
		t.Fatalf("decoding cash: %v", err)
	}
	if len(body.RecentDeposits) != 3 {
		t.Fatalf("recent_deposits length = %d, want 3", len(body.RecentDeposits))
	}

	receivedByBooking := map[string]string{}
	for _, deposit := range body.RecentDeposits {
		receivedByBooking[deposit.BookingID] = deposit.ReceivedByName
	}
	if name := receivedByBooking[adminClearedBooking]; name != "Priya Admin" {
		t.Errorf("received_by_name for the admin-cleared deposit = %q, want %q", name, "Priya Admin")
	}
	if name := receivedByBooking[noActorBooking]; name != "" {
		t.Errorf("received_by_name for the NULL-actor deposit = %q, want empty (never invented)", name)
	}
	if name := receivedByBooking[selfDepositBooking]; name != "" {
		t.Errorf("received_by_name for the self-deposit = %q, want empty (no third party confirmed receipt)", name)
	}
}

// outstandingFor returns the outstanding amount for a technician in the reconciliation list,
// or "" if they are not present (debt cleared).
func outstandingFor(t *testing.T, resp result, technicianID string) string {
	t.Helper()
	for _, entry := range asArray(t, resp.json["reconciliation"]) {
		row := asObject(t, entry)
		if row["technician_id"] == technicianID {
			if amount, ok := row["outstanding"].(string); ok {
				return amount
			}
		}
	}
	return ""
}
