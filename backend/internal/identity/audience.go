package identity

import "fmt"

// Audience is which app a login is for. It exists because the login endpoint is SHARED between
// customers and technicians while REGISTRATION is not: an unknown phone is a new customer, and
// must never be a new technician.
type Audience string

const (
	// AudienceCustomer is find-or-create. Self-registration is correct for customers.
	AudienceCustomer Audience = "customer"
	// AudienceTechnician is find-ONLY. Technicians are provisioned on application approval.
	AudienceTechnician Audience = "technician"
)

// ParseAudience maps the wire value. An EMPTY string is AudienceCustomer, deliberately: every
// customer build already deployed omits the field, so any other default breaks their sign-in the
// moment this ships — and it fails as a generic OTP error, which reads like a bad code.
func ParseAudience(raw string) (Audience, error) {
	switch Audience(raw) {
	case "", AudienceCustomer:
		return AudienceCustomer, nil
	case AudienceTechnician:
		return AudienceTechnician, nil
	default:
		return "", fmt.Errorf("identity: unknown audience %q", raw)
	}
}
