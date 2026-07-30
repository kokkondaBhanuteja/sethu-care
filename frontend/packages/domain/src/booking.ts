// The booking lifecycle, as the apps need to reason about it.
//
// The backend's state machine (backend/internal/booking/statemachine.go) is the only authority on
// what transition is legal, and no client may second-guess it: every action button in the apps is
// driven by the server's `allowed_actions`, never by a table in here. What this module owns is the
// PRESENTATION vocabulary — is this booking finished, is it live, which history group does it
// belong to, and is this string from the wire even a state at all.

/**
 * Every booking state, in lifecycle order.
 *
 * Declared here rather than imported from @sethu/api-client because this package is a pure leaf by
 * rule (see CLAUDE.md) — mirroring backend constants verbatim IS its job. The admin app's
 * `lib/http/bookingStateContract.ts` pins this list to the generated union at compile time, so a
 * backend change that regenerates the client cannot leave this behind silently.
 */
export const BOOKING_STATES = [
  "DRAFT",
  "CONFIRMED",
  "SEARCHING",
  "ASSIGNED",
  "EN_ROUTE",
  "ARRIVED",
  "IN_PROGRESS",
  "AWAITING_COMPLETION",
  "COMPLETED",
  "ESCALATED",
  "RESCHEDULED",
  "CANCELLED",
  "FAILED",
] as const;

export type BookingState = (typeof BOOKING_STATES)[number];

/**
 * States from which nothing further can happen.
 *
 * CANCELLED IS NOT TERMINAL, and that is not an oversight. The admin rescue console has a
 * ten-second cancel undo, whose compensation is CANCELLED → ESCALATED, so treating cancelled as
 * final would make the undo look impossible. COMPLETED and FAILED are terminal because both have
 * moved money.
 */
export const TERMINAL_BOOKING_STATES: ReadonlySet<BookingState> = new Set(["COMPLETED", "FAILED"]);

export function isTerminalBookingState(state: BookingState): boolean {
  return TERMINAL_BOOKING_STATES.has(state);
}

/**
 * States where a technician is committed to the job — assigned, travelling, or on site.
 *
 * This is the client-side mirror of what the cancel guard tests server-side: past the free window,
 * cancellation survives only while nobody is committed. The screen uses it to choose its COPY; the
 * server decides the outcome, and `allowed_actions` decides whether the button exists at all.
 */
export const COMMITTED_BOOKING_STATES: ReadonlySet<BookingState> = new Set([
  "ASSIGNED",
  "EN_ROUTE",
  "ARRIVED",
  "IN_PROGRESS",
  "AWAITING_COMPLETION",
]);

export function hasCommittedTechnician(state: BookingState): boolean {
  return COMMITTED_BOOKING_STATES.has(state);
}

/**
 * The customer's history grouping (Booking-Workflow-Decisions D4).
 *
 * "hidden" is load-bearing: D4 says a customer sees only active and completed work, never a
 * graveyard of cancellations. CANCELLED and FAILED rows still exist server-side for ops, finance
 * and audit — they are simply not the customer's list. Returning a group rather than a boolean
 * keeps that decision in one place instead of scattering `state !== "CANCELLED"` filters.
 */
export type BookingHistoryGroup = "active" | "completed" | "hidden";

export function bookingHistoryGroup(state: BookingState): BookingHistoryGroup {
  switch (state) {
    case "COMPLETED":
      return "completed";
    case "CANCELLED":
    case "FAILED":
      return "hidden";
    case "DRAFT":
    case "CONFIRMED":
    case "SEARCHING":
    case "ASSIGNED":
    case "EN_ROUTE":
    case "ARRIVED":
    case "IN_PROGRESS":
    case "AWAITING_COMPLETION":
    case "ESCALATED":
    case "RESCHEDULED":
      return "active";
  }
}

/**
 * Narrow a value off the wire into a BookingState.
 *
 * This exists because huma is configured with `FieldsOptionalByDefault = true`, so EVERY field on
 * every generated response type is optional — including `state`. Without a narrowing function at
 * the boundary, each screen would either non-null-assert (a crash waiting for a contract change) or
 * grow its own ad-hoc default.
 *
 * Returns null rather than throwing, and never guesses a default: a booking whose state we cannot
 * read is a booking we must not render as if it were fine.
 */
export function parseBookingState(value: string | undefined | null): BookingState | null {
  if (!value) return null;
  return (BOOKING_STATES as readonly string[]).includes(value) ? (value as BookingState) : null;
}
