import type { BookingResponse } from "@sethu/api-client";
import { parseBookingState } from "@sethu/domain";

import type { LiveBooking, LiveTechnician } from "./live.types";

// PURE mapper: wire shape in, screen shape out.

function toDate(raw: string | undefined): Date | null {
  if (!raw) return null;
  const parsed = new Date(raw);
  // An unparseable timestamp becomes null rather than an Invalid Date, which would render as "NaN" in a
  // countdown and silently poison every comparison it touches.
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function toTechnician(raw: BookingResponse["technician"]): LiveTechnician | null {
  if (!raw?.name) return null;
  return {
    name: raw.name,
    employeeId: raw.employee_id ?? "",
    photoUrl: raw.photo_url ?? "",
    rating: raw.rating ?? 0,
    // Defaults to 0, which the card renders as "New". That is the safe direction: an unknown count must
    // never present as a rating somebody earned.
    ratingCount: raw.rating_count ?? 0,
  };
}

/**
 * Narrow a booking response into what the live screen renders.
 *
 * Returns null when there is no id or no readable state. `parseBookingState` returns null rather than
 * guessing a default, and this honours that: a booking whose state we cannot read must not be rendered as
 * if it were fine, because every affordance on the screen is chosen from that state.
 */
export function toLiveBooking(raw: BookingResponse): LiveBooking | null {
  const state = parseBookingState(raw.state);
  if (!raw.booking_id || !state) return null;

  return {
    id: raw.booking_id,
    state,
    serviceName: raw.service_name ?? "",
    address: raw.address ?? "",
    quotedTotalPaise: raw.quoted_total_paise ?? 0,
    version: raw.version ?? 0,
    technician: toTechnician(raw.technician),
    stateSince: toDate(raw.state_since),
    createdAt: toDate(raw.created_at) ?? new Date(0),
    cancellableUntil: toDate(raw.cancellable_until),
    // The server's list, verbatim. Never filtered or extended here — the screen's affordances ARE this
    // array, and editing it in the mapper is how a client-side state machine grows by accident.
    allowedActions: raw.allowed_actions ?? [],
    paymentReference: raw.payment_reference ?? "",
    paymentStatus: raw.payment_status ?? "",
  };
}
