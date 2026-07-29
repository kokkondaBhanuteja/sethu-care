package booking

import "github.com/kokkondaBhanuteja/sethu-care/internal/identity"

// CanPerform reports whether a role is permitted to perform an action at all. This is the
// ROLE half of authorization; OWNERSHIP (acting only on your own booking, or a job assigned
// to you) is enforced separately in Apply, because it depends on the booking row.
//
// ADMIN may perform any action — ops runs the business and needs to drive every transition
// by hand. Everyone else is restricted to the actions their part of the flow owns:
//   - CUSTOMER confirms, cancels, or reschedules their booking — and ATTESTS the two moments
//     that need their consent: that the technician arrived, and that the work is done.
//   - TECHNICIAN moves the job through the field: departs, arrives, the OTP steps, and may
//     escalate when something on site blocks them.
//   - SEARCH, ASSIGN, FAIL and RESUME are ops-only (dispatch and recovery).
//
// WHY THE CUSTOMER MAY VERIFY. The dual-OTP exists because the customer had no app: it is a
// channel for their consent to reach the system THROUGH the technician. Now that the customer
// holds an authenticated session, that session IS the possession factor, and a tap from it is
// stronger evidence than a six-digit code read aloud and typed by the other party.
//
// The guarantee survives because it never rested on the code alone: VERIFY_START is legal only
// from ARRIVED and VERIFY_COMPLETION only from AWAITING_COMPLETION, and only the technician can
// reach either. So both halves still require BOTH parties to act — the technician to move the
// job to the door, the customer to say what happened there. The OTP path stays for the customer
// who cannot attest in-app.
//
// GO LESSON — the switch is watched by the `exhaustive` linter. Add a 14th Action and the
// build fails here until you decide, explicitly, which roles may perform it. Authorization
// can never silently default-open for a new action.
func CanPerform(role identity.Role, action Action) bool {
	if role == identity.RoleAdmin {
		return true
	}
	switch action {
	case ActionConfirm, ActionCancel, ActionReschedule:
		return role == identity.RoleCustomer
	case ActionVerifyStart, ActionVerifyCompletion:
		// Either party may assert these: the technician by entering the customer's code, or the
		// customer by attesting from their own session. See the note above.
		return role == identity.RoleTechnician || role == identity.RoleCustomer
	case ActionDepart, ActionArrive, ActionRequestCompletion, ActionEscalate:
		return role == identity.RoleTechnician
	case ActionSearch, ActionAssign, ActionFail, ActionResume:
		return false // admin-only; admin already returned true above
	}
	return false
}
