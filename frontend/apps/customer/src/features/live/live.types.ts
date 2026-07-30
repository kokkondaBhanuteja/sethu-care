import type { BookingState } from "@sethu/domain";

// The live-booking screen's own shapes. Post-mapper, so every field the screen renders is present or
// explicitly null — never `undefined` from a generated optional.

/** Who is coming. Absent until dispatch assigns someone. */
export interface LiveTechnician {
  name: string;
  employeeId: string;
  photoUrl: string;
  rating: number;
  /**
   * How many ratings that average is built on.
   *
   * Load-bearing: `technicians.rating` DEFAULTS TO 5.00, so a technician nobody has rated looks
   * perfect. Zero here means "New" — a claim we can stand behind — rather than a five-star score
   * nobody earned.
   */
  ratingCount: number;
}

/**
 * The actions the SERVER says are available right now.
 *
 * The screen renders buttons from this list and nothing else. It deliberately does NOT keep a
 * client-side state machine: the backend owns transition legality, and a second copy of those rules in
 * the app would drift and start offering actions the server refuses.
 */
export type LiveAction = string;

export interface LiveBooking {
  id: string;
  state: BookingState;
  serviceName: string;
  address: string;
  quotedTotalPaise: number;
  /** Echoed back on a transition for optimistic-concurrency protection. */
  version: number;
  technician: LiveTechnician | null;
  /** When the booking last entered its current state — the client stamps stages from this, not its own clock. */
  stateSince: Date | null;
  createdAt: Date;
  /**
   * The server's cancellation deadline. null means no deadline applies.
   *
   * The countdown renders from THIS, never from a timer the client started at booking time: a client
   * clock drifts, sleeps with the device, and disagrees with the server that will actually accept or
   * refuse the cancel.
   */
  cancellableUntil: Date | null;
  allowedActions: LiveAction[];
  paymentReference: string;
  paymentStatus: string;
}
