package booking

import (
	"fmt"
	"time"
)

// istOffset is India Standard Time as a fixed zone.
//
// Deliberately NOT time.LoadLocation("Asia/Kolkata"): that reads the host's tzdata, which a
// scratch container may not carry, and the failure mode is a service that refuses every booking
// because it cannot tell the time. India has observed no daylight saving since 1945 and has a
// single zone, so a fixed +05:30 is not an approximation here — it is the whole rule. The
// dispatch and candidate queries do the same arithmetic in SQL (`AT TIME ZONE 'Asia/Kolkata'`).
var istOffset = time.FixedZone("IST", int((5*time.Hour + 30*time.Minute).Seconds()))

// minutesInDay bounds an operating window. A window of 0..minutesInDay is "always open", which
// is the default and means this gate is off until someone configures it.
const minutesInDay = 24 * 60

// OutsideOperatingHoursError means we are closed right now. It carries the window so the app can
// say WHEN we open rather than only that we are shut — "we open at 7:00" is a reason to come
// back, "we are closed" is a reason to uninstall.
type OutsideOperatingHoursError struct {
	// OpensAtMinute and ClosesAtMinute are minutes past midnight, IST.
	OpensAtMinute  int
	ClosesAtMinute int
}

func (closed *OutsideOperatingHoursError) Error() string {
	return fmt.Sprintf("booking: we are closed right now — bookings open %s to %s IST",
		formatMinute(closed.OpensAtMinute), formatMinute(closed.ClosesAtMinute))
}

func formatMinute(minute int) string {
	return fmt.Sprintf("%02d:%02d", minute/60, minute%60)
}

// operatingHours is the configured window, in minutes past midnight IST.
type operatingHours struct {
	openMinute  int
	closeMinute int
}

// alwaysOpen is the default: the gate does nothing until configured, matching how an unseeded
// service_areas table serves everywhere. An unconfigured deployment must not refuse every
// booking — that is a worse failure than the one this prevents.
func alwaysOpen() operatingHours {
	return operatingHours{openMinute: 0, closeMinute: minutesInDay}
}

func (hours operatingHours) always() bool {
	return hours.openMinute <= 0 && hours.closeMinute >= minutesInDay
}

// admits reports whether a booking may be placed at this instant.
//
// Pure — `now` is a parameter — so every boundary is testable without waiting for a clock.
//
// A window that WRAPS midnight (open 22:00, close 06:00) is read as spanning the night rather
// than as an empty window. Refusing every booking for a legitimately-configured overnight shift
// would be the more expensive misreading, and a 24-hour operation is expressed by the
// always-open default rather than by wrapping.
func (hours operatingHours) admits(now time.Time) bool {
	if hours.always() {
		return true
	}
	local := now.In(istOffset)
	minute := local.Hour()*60 + local.Minute()

	if hours.openMinute <= hours.closeMinute {
		return minute >= hours.openMinute && minute < hours.closeMinute
	}
	return minute >= hours.openMinute || minute < hours.closeMinute
}

// WithOperatingHours restricts when a customer may place a booking, in minutes past midnight IST
// (7am to 9pm is 420, 1260). Outside the window Create refuses with OutsideOperatingHoursError.
//
// WHY THIS GATE EXISTS. It is the serviceability problem in the time dimension. Candidate
// eligibility already requires the job's minute to fall inside a technician's shift
// (db/queries/ops.sql), so a 2am booking finds nobody, sits in SEARCHING for the full dispatch
// timeout, auto-FAILs and auto-issues a goodwill credit with no human in the loop. Refusing up
// front tells the customer something true and actionable instead.
//
// Values outside 0..1440, or an empty same-minute window, are ignored rather than honoured: a
// fat-fingered setting must not silently close the business.
func WithOperatingHours(openMinute, closeMinute int) Option {
	return func(service *Service) {
		if openMinute < 0 || closeMinute < 0 || openMinute > minutesInDay || closeMinute > minutesInDay {
			return
		}
		if openMinute == closeMinute {
			return
		}
		service.hours = operatingHours{openMinute: openMinute, closeMinute: closeMinute}
	}
}
