package httpapi_test

import (
	"net/http"
	"testing"
)

func TestRegisterDeviceTokenIsIdempotent(t *testing.T) {
	env := newServer(t)
	_, technicianToken := env.technicianWithToken(t)
	body := `{"platform":"ios","token":"fcm-token-abc"}`

	for attempt := 1; attempt <= 2; attempt++ {
		if response := env.do(t, http.MethodPost, "/me/devices", body, technicianToken); response.code != http.StatusNoContent {
			t.Fatalf("attempt %d: POST /me/devices = %d, want 204", attempt, response.code)
		}
	}

	var rowCount int
	if err := env.pool.QueryRow(t.Context(),
		`SELECT count(*) FROM device_tokens WHERE token = 'fcm-token-abc'`).Scan(&rowCount); err != nil {
		t.Fatalf("counting tokens: %v", err)
	}
	if rowCount != 1 {
		t.Fatalf("device_tokens rows = %d, want 1 after re-registering the same token", rowCount)
	}
}

// Signing out must revoke the device, or the next technician to hold this handset receives the
// previous one's job notifications.
func TestDeleteDeviceTokenRemovesTheRow(t *testing.T) {
	env := newServer(t)
	_, technicianToken := env.technicianWithToken(t)
	env.do(t, http.MethodPost, "/me/devices", `{"platform":"android","token":"fcm-token-xyz"}`, technicianToken)

	if response := env.do(t, http.MethodDelete, "/me/devices/fcm-token-xyz", "", technicianToken); response.code != http.StatusNoContent {
		t.Fatalf("DELETE /me/devices = %d, want 204", response.code)
	}
	var rowCount int
	if err := env.pool.QueryRow(t.Context(),
		`SELECT count(*) FROM device_tokens WHERE token = 'fcm-token-xyz'`).Scan(&rowCount); err != nil {
		t.Fatalf("counting tokens: %v", err)
	}
	if rowCount != 0 {
		t.Fatalf("device_tokens rows = %d, want 0 after delete", rowCount)
	}
}

// TestRegisterDeviceTokenReassignsOwnerOnHandoff pins the design decision the migration's comment
// makes: registration is keyed on the TOKEN, not on (user, platform). A second technician
// registering the SAME token (the handset changed hands) must become its owner — an
// (user, platform) key would instead leave the token pointed at the first technician, sending
// job-dispatch push to whoever no longer holds the phone.
func TestRegisterDeviceTokenReassignsOwnerOnHandoff(t *testing.T) {
	env := newServer(t)
	firstTechnicianID, firstToken := env.technicianWithToken(t)
	secondTechnicianID, secondToken := env.technicianWithToken(t)

	if response := env.do(t, http.MethodPost, "/me/devices", `{"platform":"android","token":"fcm-token-handoff"}`, firstToken); response.code != http.StatusNoContent {
		t.Fatalf("first registration: POST /me/devices = %d, want 204", response.code)
	}
	if response := env.do(t, http.MethodPost, "/me/devices", `{"platform":"android","token":"fcm-token-handoff"}`, secondToken); response.code != http.StatusNoContent {
		t.Fatalf("second registration: POST /me/devices = %d, want 204", response.code)
	}

	var ownerID string
	if err := env.pool.QueryRow(t.Context(),
		`SELECT user_id::text FROM device_tokens WHERE token = 'fcm-token-handoff'`).Scan(&ownerID); err != nil {
		t.Fatalf("reading owner: %v", err)
	}
	if ownerID != secondTechnicianID.String() {
		t.Fatalf("device_tokens owner = %s, want the second technician %s (the first, %s, should have lost it)",
			ownerID, secondTechnicianID, firstTechnicianID)
	}
}
