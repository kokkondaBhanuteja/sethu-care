package httpapi_test

import (
	"net/http"
	"strings"
	"testing"
)

// The gap this whole file closes: POST /me/availability used to flip is_online unconditionally,
// trusting the provider app's client-side refusal to be the only thing stopping a suspended or
// blocked technician from appearing online. Every test below fails against that unfixed code —
// each says explicitly why.

// A SUSPENDED technician (live suspension — suspended_until in the future, exactly what
// suspendTechnician seeds) must be refused. FAILS against the unfixed code: the old handler
// called identity.SetAvailability directly, which flips is_online with no standing read at all,
// so this would have returned 200.
func TestSetAvailabilityRefusesSuspendedTechnician(t *testing.T) {
	env := newServer(t)
	technicianID, technicianToken := env.technicianWithToken(t)
	env.suspendTechnician(t, technicianID, "fraud_suspected", "escalated to legal, do not disclose")

	response := env.do(t, http.MethodPost, "/me/availability", `{"online":true}`, technicianToken)
	if response.code != http.StatusUnprocessableEntity {
		t.Fatalf("suspended technician setAvailability(online=true) = %d, want 422: %s", response.code, response.body)
	}

	var isOnline bool
	if err := env.pool.QueryRow(t.Context(),
		`SELECT is_online FROM technicians WHERE user_id = $1`, technicianID).Scan(&isOnline); err != nil {
		t.Fatalf("reading technician: %v", err)
	}
	if isOnline {
		t.Error("is_online = true after a refused availability request; the refusal must not partially apply")
	}
}

// A BLOCKED technician must be refused exactly the same way as a suspended one — BLOCKED has no
// suspended_until at all, so this also exercises the "BLOCKED always, no live-window check"
// branch of the standing gate. FAILS against the unfixed code for the same reason as the
// suspended case: no standing was ever read before flipping is_online.
func TestSetAvailabilityRefusesBlockedTechnician(t *testing.T) {
	env := newServer(t)
	technicianID, technicianToken := env.technicianWithToken(t)
	env.blockTechnician(t, technicianID, "policy_violation", "permanently removed, do not disclose")

	response := env.do(t, http.MethodPost, "/me/availability", `{"online":true}`, technicianToken)
	if response.code != http.StatusUnprocessableEntity {
		t.Fatalf("blocked technician setAvailability(online=true) = %d, want 422: %s", response.code, response.body)
	}
}

// The ordinary path must not regress: an ACTIVE technician (an explicit ACTIVE row, not
// merely the absence of one — see the no-row test below for that distinct case) still goes
// online. This does NOT fail against the unfixed code — it is the regression guard proving the
// fix does not also break the common case.
func TestSetAvailabilityStillSucceedsForActiveTechnician(t *testing.T) {
	env := newServer(t)
	technicianID, technicianToken := env.technicianWithToken(t)
	env.exec(t,
		`INSERT INTO provider_admin_states (technician_id, standing, version) VALUES ($1, 'ACTIVE', 1)`,
		technicianID)

	response := env.do(t, http.MethodPost, "/me/availability", `{"online":true}`, technicianToken)
	if response.code != http.StatusOK {
		t.Fatalf("active technician setAvailability(online=true) = %d, want 200: %s", response.code, response.body)
	}

	var isOnline bool
	if err := env.pool.QueryRow(t.Context(),
		`SELECT is_online FROM technicians WHERE user_id = $1`, technicianID).Scan(&isOnline); err != nil {
		t.Fatalf("reading technician: %v", err)
	}
	if !isOnline {
		t.Error("is_online = false after an accepted availability request")
	}
}

// THE TEST THAT MATTERS MOST. A technician with NO provider_admin_states row at all — which is
// most technicians, since the row is only ever written by an admin action — must still be able
// to go online. Absence means ACTIVE at version 0 (providerops/standing.go's own documented
// rule for standingForUpdate); a gate that treated a missing row as "not active" would lock out
// every technician nobody has ever suspended or blocked. This test seeds NOTHING into
// provider_admin_states (technicianWithToken alone leaves it absent), so it also fails loudly —
// a 422 here, not a 200 — if the fix is ever written the wrong way round (e.g. "found no
// ACTIVE row" instead of "found no BLOCKED/live-SUSPENDED row"). It also passes against the
// unfixed code (which never reads standing at all), so on its own it would not catch a missing
// fix — it exists to catch a WRONG fix, alongside the suspended/blocked tests above which do
// catch a missing one.
func TestSetAvailabilitySucceedsWithNoStandingRow(t *testing.T) {
	env := newServer(t)
	_, technicianToken := env.technicianWithToken(t)

	response := env.do(t, http.MethodPost, "/me/availability", `{"online":true}`, technicianToken)
	if response.code != http.StatusOK {
		t.Fatalf("technician with no standing row setAvailability(online=true) = %d, want 200: %s", response.code, response.body)
	}
}

// A SUSPENDED technician may still go OFFLINE — the new refusal only ever blocks the ONLINE
// transition, never the reverse. This does NOT fail against the unfixed code (which allowed
// every transition); it guards against an overzealous fix that gates both directions.
func TestSetAvailabilityAllowsSuspendedTechnicianToGoOffline(t *testing.T) {
	env := newServer(t)
	technicianID, technicianToken := env.technicianWithToken(t)
	env.suspendTechnician(t, technicianID, "fraud_suspected", "escalated to legal, do not disclose")

	response := env.do(t, http.MethodPost, "/me/availability", `{"online":false}`, technicianToken)
	if response.code != http.StatusOK {
		t.Fatalf("suspended technician setAvailability(online=false) = %d, want 200: %s", response.code, response.body)
	}
}

// THE SECURITY TEST for this endpoint, mirroring TestProfileNeverLeaksSuspendReasonOrNote: the
// refusal body must never carry the suspend reason or the ops note, or a technician under
// investigation learns exactly that from the very call that refuses them. FAILS against a naive
// fix that returns fmt.Errorf("suspended: %s (%s)", reason, note) or similar instead of the bare
// sentinel ErrNotAvailableForDuty.
func TestSetAvailabilityRefusalDoesNotLeakSuspendReasonOrNote(t *testing.T) {
	env := newServer(t)
	technicianID, technicianToken := env.technicianWithToken(t)
	env.suspendTechnician(t, technicianID, "fraud_suspected", "escalated to legal, do not disclose")

	response := env.do(t, http.MethodPost, "/me/availability", `{"online":true}`, technicianToken)
	if response.code != http.StatusUnprocessableEntity {
		t.Fatalf("suspended technician setAvailability(online=true) = %d, want 422: %s", response.code, response.body)
	}
	for _, forbidden := range []string{"fraud_suspected", "escalated to legal", "do not disclose", "SUSPENDED"} {
		if strings.Contains(response.body, forbidden) {
			t.Errorf("availability refusal leaked %q; body = %s", forbidden, response.body)
		}
	}
}
