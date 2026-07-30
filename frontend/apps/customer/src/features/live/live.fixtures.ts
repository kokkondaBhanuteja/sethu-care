import type { LiveBooking, LiveTechnician } from "./live.types";

// POST-MAPPER fixtures for the live screen, imported by STORIES ONLY.
//
// Dates are built from a FIXED base rather than `new Date()`, so a story renders the same thing every
// time it is opened and a visual review is comparing the design, not the clock.

const BASE = new Date("2026-07-30T09:00:00+05:30");

function at(offsetSeconds: number): Date {
  return new Date(BASE.getTime() + offsetSeconds * 1000);
}

const technician: LiveTechnician = {
  name: "Asha Reddy",
  employeeId: "SC-1042",
  photoUrl: "",
  rating: 4.8,
  ratingCount: 126,
};

/** A technician nobody has rated yet. rating is 5.00 by DB default — this must read as "New". */
const newTechnician: LiveTechnician = {
  name: "Imran Sheikh",
  employeeId: "SC-2088",
  photoUrl: "",
  rating: 5,
  ratingCount: 0,
};

const base: LiveBooking = {
  id: "bk-1",
  state: "CONFIRMED",
  serviceName: "AC service & deep clean",
  address: "14 Residency Rd, Bengaluru 560025",
  quotedTotalPaise: 59900,
  version: 1,
  technician: null,
  stateSince: at(0),
  createdAt: at(-5),
  cancellableUntil: at(60),
  allowedActions: ["CANCEL"],
  paymentReference: "",
  paymentStatus: "",
};

export const liveFixtures = {
  /** Just confirmed, full cancel window ahead. */
  confirmed: base,

  /** Searching, still inside the free window. */
  searching: { ...base, state: "SEARCHING", stateSince: at(3) } satisfies LiveBooking,

  /**
   * Searching well past the window with nobody assigned.
   *
   * The case D2a exists for: the deadline has passed but NO technician is committed, so CANCEL is still
   * offered. Under the original flat 60-second rule the affordance would be gone while the customer
   * waits out another nine minutes with nothing to cancel against.
   */
  searchingLong: {
    ...base,
    state: "SEARCHING",
    stateSince: at(3),
    cancellableUntil: at(60),
    allowedActions: ["CANCEL"],
  } satisfies LiveBooking,

  /** Assigned inside the window — cancel still free. */
  assigned: {
    ...base,
    state: "ASSIGNED",
    technician,
    stateSince: at(30),
    version: 2,
    allowedActions: ["CANCEL"],
  } satisfies LiveBooking,

  /**
   * Assigned, window closed, technician committed. The server has dropped CANCEL from allowed_actions,
   * so the affordance is GONE — not disabled.
   */
  assignedLocked: {
    ...base,
    state: "ASSIGNED",
    technician,
    stateSince: at(90),
    cancellableUntil: at(60),
    version: 2,
    allowedActions: [],
  } satisfies LiveBooking,

  enRoute: {
    ...base,
    state: "EN_ROUTE",
    technician,
    stateSince: at(200),
    cancellableUntil: at(60),
    version: 3,
    allowedActions: [],
  } satisfies LiveBooking,

  /** At the door. The customer may now attest that work has started. */
  arrived: {
    ...base,
    state: "ARRIVED",
    technician,
    stateSince: at(600),
    cancellableUntil: at(60),
    version: 4,
    allowedActions: ["VERIFY_START"],
  } satisfies LiveBooking,

  inProgress: {
    ...base,
    state: "IN_PROGRESS",
    technician,
    stateSince: at(700),
    cancellableUntil: at(60),
    version: 5,
    allowedActions: [],
  } satisfies LiveBooking,

  /** Technician says it is done; the customer confirms. */
  awaitingCompletion: {
    ...base,
    state: "AWAITING_COMPLETION",
    technician,
    stateSince: at(4000),
    cancellableUntil: at(60),
    version: 6,
    allowedActions: ["VERIFY_COMPLETION"],
  } satisfies LiveBooking,

  completed: {
    ...base,
    state: "COMPLETED",
    technician,
    stateSince: at(4200),
    cancellableUntil: at(60),
    version: 7,
    allowedActions: [],
    paymentReference: "SC-PAY-88213",
    paymentStatus: "PENDING",
  } satisfies LiveBooking,

  /** Automation gave up; a human is placing it. technician_id is nulled, so no card. */
  escalated: {
    ...base,
    state: "ESCALATED",
    technician: null,
    stateSince: at(620),
    cancellableUntil: at(60),
    version: 8,
    allowedActions: ["CANCEL"],
  } satisfies LiveBooking,

  cancelled: {
    ...base,
    state: "CANCELLED",
    stateSince: at(40),
    version: 9,
    allowedActions: [],
  } satisfies LiveBooking,

  /** Nobody could be found. The customer was not charged. */
  failed: {
    ...base,
    state: "FAILED",
    stateSince: at(600),
    version: 10,
    allowedActions: [],
  } satisfies LiveBooking,

  /** An unrated technician: must render "New", not five stars. */
  assignedNewTechnician: {
    ...base,
    state: "ASSIGNED",
    technician: newTechnician,
    stateSince: at(30),
    version: 2,
    allowedActions: ["CANCEL"],
  } satisfies LiveBooking,
} satisfies Record<string, LiveBooking>;

/** The instant stories render "now" at, so countdowns are deterministic. */
export const fixtureNow = at(20);

/** Well past every window, for the states where the countdown must be absent. */
export const fixtureNowLate = at(700);
