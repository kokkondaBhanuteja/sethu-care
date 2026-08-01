// Package topics is the registry of outbox event names — the contract between the PUBLISHER of a
// domain event (booking, reviews) and its CONSUMERS (the app wiring, notifications). The event name
// is the entire coupling: publisher and consumer agree only by using the SAME string. Defining each
// once here, as a typed constant, turns a typo into a compile error instead of a silently dropped
// event (the classic failure of stringly-typed pub/sub).
//
// This is a pure leaf: it imports nothing internal and is safe for any package to import. Names are
// the ROADMAP §8 event catalogue.
package topics

// EventName is an outbox event/topic name, e.g. "booking.completed".
type EventName string

const (
	// Booking lifecycle (published by internal/booking as transitions apply).
	BookingCreated            EventName = "booking.created"
	BookingConfirmed          EventName = "booking.confirmed"
	BookingAssigned           EventName = "booking.assigned"
	TechnicianEnRoute         EventName = "technician.en_route"
	TechnicianArrived         EventName = "technician.arrived"
	BookingStarted            EventName = "booking.started"
	BookingAwaitingCompletion EventName = "booking.awaiting_completion"
	BookingCompleted          EventName = "booking.completed"
	BookingEscalated          EventName = "booking.escalated"
	BookingFailed             EventName = "booking.failed"
	BookingCancelled          EventName = "booking.cancelled"
	BookingRescheduled        EventName = "booking.rescheduled"

	// Reviews (published by internal/reviews on submit).
	ReviewSubmitted EventName = "review.submitted"

	// The appliance store, slice C3 (docs/superpowers/specs/2026-08-01-appliance-store-design.md).
	//
	// OrderPaid is published by internal/ledger.CaptureUPIPayment, in the SAME transaction as
	// marking a PRODUCT order PAID — the durable, at-least-once trigger for fulfilment, decoupled
	// from ledger ever needing to know how a product order gets fulfilled. Consumed by
	// internal/app, which claims the order's units (internal/catalog.ClaimUnits) or, if stock ran
	// out between checkout and payment, records the out-of-stock refund
	// (internal/ledger.RecordOutOfStockRefund).
	OrderPaid EventName = "order.paid"
	// ApplianceSold is ROADMAP.md:310's event, published by internal/catalog.ClaimUnits — one
	// event per claimed product_unit, in the SAME transaction as stamping its owner/sold_at/
	// warranty_expires_at. Consumed by internal/app to auto-create the delivery-and-installation
	// booking (MANUAL assignment — see internal/dispatch's ListSearchingBookingsForDispatch for
	// why that stays true even once the booking is CONFIRMED and searching).
	ApplianceSold EventName = "appliance.sold"
)

// All lists every registered event name, in publish order. Useful for tests that assert the
// publisher and consumers only traffic in known topics.
func All() []EventName {
	return []EventName{
		BookingCreated, BookingConfirmed, BookingAssigned, TechnicianEnRoute,
		TechnicianArrived, BookingStarted, BookingAwaitingCompletion, BookingCompleted,
		BookingEscalated, BookingFailed, BookingCancelled, BookingRescheduled,
		ReviewSubmitted,
		OrderPaid, ApplianceSold,
	}
}

// String returns the wire value, for the string-typed outbox APIs (Event.EventType, Subscribe).
func (name EventName) String() string { return string(name) }
