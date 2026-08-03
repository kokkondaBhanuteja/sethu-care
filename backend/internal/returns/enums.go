package returns

import "fmt"

// The return vocabularies, persisted as TEXT + CHECK on order_returns
// (00039_appliance_returns.sql) and pinned to those CHECKs by internal/schema/drift_test.go.
// Values are UPPER_SNAKE per the repo's enum policy; any admin wire spelling belongs in httpapi,
// mapped at the boundary, exactly as internal/alert's own enums note.

// Status is where a return stands. Six values, and the customer moves NONE of them: returns are
// ops-only (design §1 — ROADMAP.md:584 already ruled "no returns automation", and there is no
// GET /me/orders for a customer to list a purchase from in the first place).
//
// The legal edges are:
//
//	          -> REQUESTED   an operator opened it
//	REQUESTED -> APPROVED    an operator decided to take the appliance back
//	REQUESTED -> REJECTED    an operator refused; terminal
//	APPROVED  -> COLLECTED   THE SYSTEM: the appliance is physically back. The only step that
//	                         moves data — returned_at, the credit, orders.status = REFUNDED.
//	COLLECTED -> REFUNDED    an operator recorded the refund THEY performed in Razorpay
//	any live  -> CANCELLED   the customer changed their mind about changing their mind; terminal
//
// Legality lives in this package's Go switch, not in a DB CHECK on the edges: order_returns has
// six states and a handful of edges, so a second, dumber authority in SQL would say strictly less
// than the switch and the two would drift — the same reasoning ROADMAP §7a records for
// bookings.state having no CHECK at all.
type Status string

const (
	StatusRequested Status = "REQUESTED"
	StatusApproved  Status = "APPROVED"
	StatusCollected Status = "COLLECTED"
	StatusRefunded  Status = "REFUNDED"
	StatusRejected  Status = "REJECTED"
	StatusCancelled Status = "CANCELLED"
)

// AllStatuses lists every return status, in declaration order. The drift test asserts this set
// equals the order_returns.status CHECK constraint.
func AllStatuses() []Status {
	return []Status{
		StatusRequested, StatusApproved, StatusCollected,
		StatusRefunded, StatusRejected, StatusCancelled,
	}
}

func (status Status) Valid() bool {
	switch status {
	case StatusRequested, StatusApproved, StatusCollected,
		StatusRefunded, StatusRejected, StatusCancelled:
		return true
	}
	return false
}

func (status Status) String() string { return string(status) }

// ParseStatus validates a raw string at a trust boundary (a value read back from storage).
func ParseStatus(raw string) (Status, error) {
	status := Status(raw)
	if !status.Valid() {
		return "", fmt.Errorf("returns: unknown return status %q", raw)
	}
	return status, nil
}

// ReasonCode is WHY the appliance is coming back, as the operator recorded it.
//
// It is a recorded fact for reporting and for the 7-day return-window judgement (design §8) — the
// window is a WARNING in the admin UI, never a DB CHECK, because a manufacturer servicing its own
// product will always make exceptions and refusing at the database only teaches ops to lie here.
//
// There is deliberately no CONDITION vocabulary alongside it (design §2): NEW/OPEN_BOX/
// REFURBISHED is a judgement needing open-box pricing nobody has set, and since a returned unit
// never goes back on the shelf, every value but NEW would be unreachable.
type ReasonCode string

const (
	ReasonDamagedInTransit ReasonCode = "DAMAGED_IN_TRANSIT"
	ReasonWrongItem        ReasonCode = "WRONG_ITEM"
	ReasonDefective        ReasonCode = "DEFECTIVE"
	ReasonChangedMind      ReasonCode = "CHANGED_MIND"
	ReasonNotAsDescribed   ReasonCode = "NOT_AS_DESCRIBED"
)

// AllReasonCodes lists every reason code, in declaration order. The drift test asserts this set
// equals the order_returns.reason_code CHECK constraint.
func AllReasonCodes() []ReasonCode {
	return []ReasonCode{
		ReasonDamagedInTransit, ReasonWrongItem, ReasonDefective,
		ReasonChangedMind, ReasonNotAsDescribed,
	}
}

func (reason ReasonCode) Valid() bool {
	switch reason {
	case ReasonDamagedInTransit, ReasonWrongItem, ReasonDefective,
		ReasonChangedMind, ReasonNotAsDescribed:
		return true
	}
	return false
}

func (reason ReasonCode) String() string { return string(reason) }

// ParseReasonCode validates a raw string at a trust boundary.
func ParseReasonCode(raw string) (ReasonCode, error) {
	reason := ReasonCode(raw)
	if !reason.Valid() {
		return "", fmt.Errorf("returns: unknown return reason code %q", raw)
	}
	return reason, nil
}
