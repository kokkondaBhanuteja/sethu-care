import { isTerminalBookingState, type BookingState } from "@sethu/domain";

// How often to re-read a live booking. PURE — `now` is a parameter — so every boundary below is
// testable at any instant without waiting for a clock.

const SECOND = 1000;

/**
 * Poll intervals per state, in milliseconds. `false` means stop polling.
 *
 * TWO ENTRIES THE SPEC'S TABLE OMITTED, and they are the two states a customer stares at hardest:
 *
 * - CONFIRMED. The gap between confirming and the search starting. Brief, but if it is not polled the
 *   screen sits on "confirmed" while the server has already moved to SEARCHING, and the customer
 *   watches nothing happen at the most anxious moment of the whole flow.
 * - ESCALATED. Automation gave up and a human is placing the job by hand. That resolution arrives
 *   server-side with no push to announce it, so without polling the customer is left on a dead screen
 *   until they think to reload.
 *
 * The rest are graded by how fast the state actually changes. ARRIVED and AWAITING_COMPLETION are slow
 * because they are waiting on a PERSON — the technician at the door, or the customer's own attestation —
 * and polling faster does not make a human act sooner; it just spends a customer's mobile data.
 */
const INTERVALS: Readonly<Record<BookingState, number | false>> = {
  DRAFT: false, // Not placed yet — nothing to watch.
  CONFIRMED: 3 * SECOND,
  SEARCHING: 3 * SECOND,
  ASSIGNED: 10 * SECOND,
  EN_ROUTE: 10 * SECOND,
  ARRIVED: 15 * SECOND,
  IN_PROGRESS: 20 * SECOND,
  AWAITING_COMPLETION: 15 * SECOND,
  ESCALATED: 10 * SECOND,
  RESCHEDULED: false, // Unreachable under D1 (reschedule was removed); nothing will move it.
  COMPLETED: false,
  CANCELLED: false,
  FAILED: false,
};

/**
 * Back off once a search has been running a while.
 *
 * A booking can sit in SEARCHING for the full ten-minute dispatch timeout. Polling every three seconds
 * for ten minutes is 200 requests on a phone that is probably on mobile data, to learn nothing 199
 * times. After a minute the news is not arriving in the next three seconds either.
 */
const SEARCH_BACKOFF_AFTER_MS = 60 * SECOND;
const SEARCH_BACKOFF_INTERVAL_MS = 10 * SECOND;

export interface PollInput {
  state: BookingState;
  /** When the booking entered its current state, for the search backoff. */
  stateSince: Date | null;
  now: Date;
}

/**
 * The interval to poll at, or `false` to stop.
 *
 * Terminal states are checked FIRST and separately from the table. The table already says false for
 * them, but a booking that has completed or failed must never poll regardless of what a future edit to
 * that map says — money has moved and nothing further will happen.
 */
export function pollIntervalFor({ state, stateSince, now }: PollInput): number | false {
  if (isTerminalBookingState(state)) return false;

  const base = INTERVALS[state];
  if (base === false) return false;

  if (state === "SEARCHING" && stateSince) {
    const searchingFor = now.getTime() - stateSince.getTime();
    if (searchingFor >= SEARCH_BACKOFF_AFTER_MS) return SEARCH_BACKOFF_INTERVAL_MS;
  }

  return base;
}

/**
 * Whether the data on screen is old enough to admit to.
 *
 * Three missed intervals, not one: a single slow response is normal on mobile and warning about it
 * would cry wolf constantly. Three in a row means something is actually wrong — and saying so is what
 * stops a customer trusting a stale screen, which is how someone ends up waiting for a technician whose
 * booking was cancelled twenty minutes ago.
 */
export function isStale(interval: number | false, updatedAt: number, now: number): boolean {
  if (interval === false) return false;
  return now - updatedAt > interval * 3;
}
