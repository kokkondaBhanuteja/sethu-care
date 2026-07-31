import type { BookingResponse, JobResponse } from "@sethu/api-client";
import { formatPaise, parseBookingState, type BookingState } from "@sethu/domain";

// PURE mappers: wire shapes in, screen shape out, no I/O. Kept separate from job.api.ts so the
// narrowing rules can be read — and tested — without a transport, mirroring
// features/today/today.api.map.ts and features/account/account.api.map.ts.
//
// TWO PRODUCERS, ONE SHAPE. The break-glass route (`/j/:token`) and the session route
// (`/jobs/:bookingId`) read genuinely different wire shapes — see each mapper's own comment — but
// both screens want to render the same TechnicianJob, so both mappers converge on it.

export interface TechnicianJob {
  bookingId: string;
  state: BookingState;
  serviceName: string;
  customerName: string;
  customerPhone: string;
  address: string;
  quotedTotal: string;
  /** What the SERVER says this technician may do right now. The only source of buttons. */
  allowedActions: string[];
}

/**
 * Maps `GET /jobs/link`'s wire shape (`JobResponse`) — the break-glass route's only read.
 *
 * `JobResponse` is also what `GET /me/jobs` sends (see `features/today/today.api.map.ts`'s own
 * comment on `booking_id`), and it is the ONLY shape in this contract that carries the customer's
 * name, phone and a full split address (`line1`/`city`/`pincode`) alongside a job. `quoted_total` is
 * already a formatted decimal string here, not paise.
 */
export function toJobFromLink(raw: JobResponse | undefined): TechnicianJob | null {
  const state = parseBookingState(raw?.state);
  if (!raw?.booking_id || !state) return null;

  return {
    bookingId: raw.booking_id,
    state,
    serviceName: raw.service_name ?? "",
    customerName: raw.customer_name ?? "",
    customerPhone: raw.customer_phone ?? "",
    address: [raw.line1, raw.city, raw.pincode].filter(Boolean).join(", "),
    quotedTotal: raw.quoted_total ?? "",
    allowedActions: raw.allowed_actions ?? [],
  };
}

/**
 * Maps `GET /bookings/{id}`'s wire shape (`BookingResponse`) — the session route's read, via the
 * backend's `booking.Service.GetFor`/`DetailFor`, which authorises the assigned technician as a
 * party (`internal/booking/detail.go`).
 *
 * This used to be a REAL GAP: `BookingResponse` carried no `customer_name`/`customer_phone` at all,
 * for any caller — a technician opening a job from Today (this route) landed at an address with no
 * way to call ahead, strictly worse than the SMS-link screen (`toJobFromLink` below) it replaced.
 * The backend now serves both fields here too (`bookingResponse` in `internal/httpapi/bookings.go`),
 * since `DetailFor` already restricts this endpoint to a party — the customer, the assigned
 * technician, or an admin — so surfacing the customer's own contact details back to them is not a
 * new exposure. `customer_phone` comes back absent (not a template literal, not a value at all) once
 * the customer has deleted their account; `?? ""` handles that the same way it already handles a
 * merely-not-yet-populated field. `address` is already one joined line here (`raw.address`), unlike
 * the split `line1`/`city`/`pincode` above. `quoted_total_paise` is paise, not a formatted string —
 * `formatPaise` from `@sethu/domain` does the same job `formatRupeeString` does for the other shape.
 */
export function toJobFromBooking(raw: BookingResponse | undefined): TechnicianJob | null {
  const state = parseBookingState(raw?.state);
  if (!raw?.booking_id || !state) return null;

  return {
    bookingId: raw.booking_id,
    state,
    serviceName: raw.service_name ?? "",
    customerName: raw.customer_name ?? "",
    customerPhone: raw.customer_phone ?? "",
    address: raw.address ?? "",
    quotedTotal: raw.quoted_total_paise !== undefined ? formatPaise(raw.quoted_total_paise) : "",
    allowedActions: raw.allowed_actions ?? [],
  };
}
