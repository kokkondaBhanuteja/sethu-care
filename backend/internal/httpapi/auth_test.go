package httpapi_test

import (
	"fmt"
	"net/http"
	"testing"
)

// A technician-audience verify for a phone nobody has provisioned must refuse AND write no user row.
// Creating a junk CUSTOMER here is the whole bug: the technician mistypes a digit, gets a successful
// login, and lands in an empty app with an account that will confuse every later lookup.
func TestVerifyTechnicianAudienceRefusesUnknownPhone(t *testing.T) {
	env := newServer(t)
	unknownPhone := "+919000000123"

	otpResponse := env.do(t, http.MethodPost, "/auth/otp", fmt.Sprintf(`{"phone":%q}`, unknownPhone), "")
	devCode := mustString(t, otpResponse.json, "dev_code")

	response := env.do(t, http.MethodPost, "/auth/verify",
		fmt.Sprintf(`{"phone":%q,"code":%q,"audience":"technician"}`, unknownPhone, devCode), "")
	if response.code != http.StatusUnauthorized {
		t.Fatalf("technician verify with unknown phone = %d, want 401: %s", response.code, response.body)
	}

	var userCount int
	if err := env.pool.QueryRow(t.Context(),
		`SELECT count(*) FROM users WHERE phone = $1`, unknownPhone).Scan(&userCount); err != nil {
		t.Fatalf("counting users: %v", err)
	}
	if userCount != 0 {
		t.Fatalf("users rows for unknown technician phone = %d, want 0", userCount)
	}
}

// An ABSENT audience must behave exactly as today. Every installed customer build omits the field,
// so any other default breaks sign-in for every existing user the moment this deploys.
func TestVerifyAbsentAudienceStillCreatesCustomer(t *testing.T) {
	env := newServer(t)
	newPhone := "+919000000124"

	otpResponse := env.do(t, http.MethodPost, "/auth/otp", fmt.Sprintf(`{"phone":%q}`, newPhone), "")
	devCode := mustString(t, otpResponse.json, "dev_code")

	response := env.do(t, http.MethodPost, "/auth/verify",
		fmt.Sprintf(`{"phone":%q,"code":%q}`, newPhone, devCode), "")
	if response.code != http.StatusOK {
		t.Fatalf("verify with no audience = %d, want 200: %s", response.code, response.body)
	}

	var role string
	if err := env.pool.QueryRow(t.Context(),
		`SELECT role FROM users WHERE phone = $1`, newPhone).Scan(&role); err != nil {
		t.Fatalf("reading created user: %v", err)
	}
	if role != "CUSTOMER" {
		t.Fatalf("role = %q, want CUSTOMER", role)
	}
}
