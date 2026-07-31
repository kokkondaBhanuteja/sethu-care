package httpapi_test

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"
)

// The screen exists so a technician can see the state ops put them in. Reading it back is the
// entire contract.
func TestProfileReturnsOwnAvailability(t *testing.T) {
	env := newServer(t)
	_, technicianToken := env.technicianWithToken(t)

	if response := env.do(t, http.MethodPost, "/me/availability", `{"online":true}`, technicianToken); response.code != http.StatusOK {
		t.Fatalf("setAvailability = %d, want 200", response.code)
	}

	response := env.do(t, http.MethodGet, "/me/profile", "", technicianToken)
	if response.code != http.StatusOK {
		t.Fatalf("GET /me/profile = %d, want 200", response.code)
	}
	var body struct {
		Online   bool   `json:"online"`
		Standing string `json:"standing"`
	}
	if err := json.Unmarshal([]byte(response.body), &body); err != nil {
		t.Fatalf("decoding profile: %v", err)
	}
	if !body.Online {
		t.Error("online = false after setting availability true")
	}
	if body.Standing != "ACTIVE" {
		t.Errorf("standing = %q, want ACTIVE", body.Standing)
	}
}

// THE SECURITY TEST. SuspendReason includes fraud_suspected and the ops note is free text.
// Echoing either tells a technician under investigation that they are under investigation.
func TestProfileNeverLeaksSuspendReasonOrNote(t *testing.T) {
	env := newServer(t)
	technicianID, technicianToken := env.technicianWithToken(t)
	env.suspendTechnician(t, technicianID, "fraud_suspected", "escalated to legal, do not disclose")

	// Verify the suspension actually landed with the reason and note populated — otherwise this
	// test would pass even against a handler that echoes everything, because there would be
	// nothing sensitive in the row to leak.
	var landedStanding, landedReason, landedNote string
	if err := env.pool.QueryRow(t.Context(),
		`SELECT standing, reason_code, note FROM provider_admin_states WHERE technician_id = $1`,
		technicianID).Scan(&landedStanding, &landedReason, &landedNote); err != nil {
		t.Fatalf("reading landed standing: %v", err)
	}
	if landedStanding != "SUSPENDED" || landedReason != "fraud_suspected" || landedNote != "escalated to legal, do not disclose" {
		t.Fatalf("suspension did not land as expected: standing=%q reason=%q note=%q",
			landedStanding, landedReason, landedNote)
	}

	response := env.do(t, http.MethodGet, "/me/profile", "", technicianToken)
	if response.code != http.StatusOK {
		t.Fatalf("GET /me/profile = %d, want 200", response.code)
	}
	for _, forbidden := range []string{"fraud_suspected", "escalated to legal", "do not disclose"} {
		if strings.Contains(response.body, forbidden) {
			t.Errorf("profile body leaked %q; body = %s", forbidden, response.body)
		}
	}

	var body struct {
		Standing string `json:"standing"`
	}
	if err := json.Unmarshal([]byte(response.body), &body); err != nil {
		t.Fatalf("decoding profile: %v", err)
	}
	if body.Standing != "SUSPENDED" {
		t.Errorf("standing = %q, want SUSPENDED", body.Standing)
	}
}

// A customer has no technician row; the route is technician-only.
func TestProfileRefusesCustomer(t *testing.T) {
	env := newServer(t)
	if response := env.do(t, http.MethodGet, "/me/profile", "", env.customerToken(t)); response.code != http.StatusForbidden {
		t.Errorf("customer GET /me/profile = %d, want 403", response.code)
	}
}
