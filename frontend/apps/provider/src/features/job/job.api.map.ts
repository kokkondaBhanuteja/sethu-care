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
 * A REAL GAP, not a mapping bug: `BookingResponse` carries no `customer_name`/`customer_phone` at
 * all, for ANY caller, technician included — those fields exist only on the technician-jobs
 * endpoints `toJobFromLink` reads above. This mapper leaves them empty rather than guessing a value
 * the wire never sent; a technician who needs to call the customer still saw that number on today's
 * job row before opening this screen (`features/today/today.api.map.ts`'s `toTodayJob`, fed by the
 * SAME `JobResponse` shape). `address` is already one joined line here (`raw.address`), unlike the
 * split `line1`/`city`/`pincode` above. `quoted_total_paise` is paise, not a formatted string —
 * `formatPaise` from `@sethu/domain` does the same job `formatRupeeString` does for the other shape.
 */
export function toJobFromBooking(raw: BookingResponse | undefined): TechnicianJob | null {
  const state = parseBookingState(raw?.state);
  if (!raw?.booking_id || !state) return null;

  return {
    bookingId: raw.booking_id,
    state,
    serviceName: raw.service_name ?? "",
    customerName: "",
    customerPhone: "",
    address: raw.address ?? "",
    quotedTotal: raw.quoted_total_paise !== undefined ? formatPaise(raw.quoted_total_paise) : "",
    allowedActions: raw.allowed_actions ?? [],
  };
}
