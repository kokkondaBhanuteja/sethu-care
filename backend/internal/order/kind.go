package order

import "fmt"

// Kind is what was purchased: a technician VISIT (SERVICE, written today by booking.Create) or
// an appliance (PRODUCT, written by this package's own Checkout — slice C2). This is the
// explicit, CHECKed fact that tells the two apart — not an inference from whether a bookings
// row happens to reference the order, because a product order and a service order otherwise
// share the same orders table and the same Status lifecycle.
//
// A service order and a product order never mix in the same cart or the same order row (see
// docs/superpowers/specs/2026-08-01-appliance-store-design.md, "What this is NOT"): buying an
// appliance and booking a repair are two separate purchases, two separate orders.
type Kind string

const (
	KindService Kind = "SERVICE"
	KindProduct Kind = "PRODUCT"
)

func AllKinds() []Kind {
	return []Kind{KindService, KindProduct}
}

func (kind Kind) Valid() bool {
	switch kind {
	case KindService, KindProduct:
		return true
	}
	return false
}

func (kind Kind) String() string { return string(kind) }

func ParseKind(raw string) (Kind, error) {
	kind := Kind(raw)
	if !kind.Valid() {
		return "", fmt.Errorf("order: unknown kind %q", raw)
	}
	return kind, nil
}
