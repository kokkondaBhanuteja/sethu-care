package subscription

import "time"

// istZone mirrors internal/booking/hours.go's deliberate choice: time.FixedZone, NOT
// time.LoadLocation("Asia/Kolkata"). A scratch container without tzdata would otherwise refuse
// every subscription lookup because it cannot resolve a zone by name, and India has observed no
// daylight saving since 1945 and has a single zone nationwide — a fixed +05:30 is not an
// approximation here, it is the whole rule. Do not invent a second timezone mechanism; if a
// third package ever needs this, hoist it, but two independent copies of one constant is not
// yet the drift this codebase's IST rule is trying to avoid.
var istZone = time.FixedZone("IST", int((5*time.Hour + 30*time.Minute).Seconds()))

// ActiveAt reports whether this subscription discounts a booking placed at `now`. Pure — `now`
// is a parameter, exactly like internal/booking's customerCancelClosed and operatingHours.admits
// — so every boundary (the instant before/at/after expiry) is testable without waiting for a
// clock or faking one.
//
// EXPIRY IS BY IST CALENDAR DATE, not by comparing raw instants against ends_at. A plan granted
// "through 31 July" must still discount a booking placed at 23:59 IST on the 31st — comparing
// exact instants would lapse the subscription at whatever arbitrary time-of-day ends_at happens
// to carry, partway through what should still be its last valid day.
//
// A booking placed after the subscription's last valid IST date is FULL PRICE, not an error —
// see the design doc's "A booking after ends_at is full price, not an error".
//
// Exported (rather than the package-private `activeAt` this method started as) because the
// admin task built on top of this package needs the SAME rule to decide whether a held-but-
// lapsed row is still "in force" for the profile card — re-deriving the IST-date comparison at
// the transport layer would be a second copy of the one rule this file exists to centralise.
func (subscription CustomerSubscription) ActiveAt(now time.Time) bool {
	if subscription.Status != StatusActive {
		return false
	}
	if now.Before(subscription.StartsAt) {
		return false
	}
	return !now.After(endOfISTDate(subscription.EndsAt))
}

// endOfISTDate returns the last instant of the IST calendar date that `t` falls on.
func endOfISTDate(t time.Time) time.Time {
	ist := t.In(istZone)
	year, month, day := ist.Date()
	return time.Date(year, month, day, 23, 59, 59, 999999999, istZone)
}
