import { listMyBookings } from "@sethu/api-client";
import { bookingHistoryGroup, parseBookingState, type BookingState } from "@sethu/domain";

export interface HistoryEntry {
  bookingId: string;
  state: BookingState;
  serviceName: string;
  city: string;
  /** A bare decimal string from the server ("599.00"); needs formatRupeeString for display. */
  quotedTotal: string;
  createdAt: Date;
  /** "" until dispatch assigns someone, and again if the job is reassigned. */
  technicianName: string;
  /** "" until a collection exists, which is after completion. */
  paymentStatus: string;
}

export interface HistoryGroups {
  active: HistoryEntry[];
  completed: HistoryEntry[];
}

// THE ONLY DATA BOUNDARY for the history list.
//
// `technician_name` and `payment_status` are on the summary (B1 step 4), which is what lets the list say
// who is coming and whether a booking is paid WITHOUT a getBooking and a getPayment per row — 2N+1
// requests for one screen, on a customer's mobile data.
//
// `quoted_total` is a bare decimal STRING ("599.00"), not paise and not pre-formatted. It carries no
// currency symbol, so it goes through formatRupeeString at the point of display.

/**
 * The customer's bookings, grouped per Booking-Workflow-Decisions D4.
 *
 * CANCELLED and FAILED are DROPPED, not shown in a third tab. D4 is explicit: the customer's list is
 * about what is happening and what was done, never a graveyard of cancellations. Those rows still exist
 * server-side for ops, finance and audit — they are simply not the customer's business.
 */
export async function fetchHistory(): Promise<HistoryGroups> {
  const response = await listMyBookings({ throwOnError: true });

  const groups: HistoryGroups = { active: [], completed: [] };

  for (const raw of response.data?.bookings ?? []) {
    const state = parseBookingState(raw.state);
    // No id or no readable state means the row cannot be opened or described. Dropped rather than
    // rendered as a tappable card that leads nowhere.
    if (!raw.booking_id || !state) continue;

    const entry: HistoryEntry = {
      bookingId: raw.booking_id,
      state,
      serviceName: raw.service_name ?? "",
      city: raw.city ?? "",
      quotedTotal: raw.quoted_total ?? "",
      createdAt: raw.created_at ? new Date(raw.created_at) : new Date(0),
      technicianName: raw.technician_name ?? "",
      paymentStatus: raw.payment_status ?? "",
    };

    const group = bookingHistoryGroup(state);
    if (group === "active") groups.active.push(entry);
    else if (group === "completed") groups.completed.push(entry);
    // "hidden" falls through deliberately — see the D4 note above.
  }

  // Newest first within each group: the booking a customer came to check is almost always the last one
  // they made.
  const newestFirst = (left: HistoryEntry, right: HistoryEntry) =>
    right.createdAt.getTime() - left.createdAt.getTime();
  groups.active.sort(newestFirst);
  groups.completed.sort(newestFirst);

  return groups;
}
