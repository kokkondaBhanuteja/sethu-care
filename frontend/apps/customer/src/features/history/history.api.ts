import { listMyBookings } from "@sethu/api-client";
import { bookingHistoryGroup, parseBookingState, type BookingState } from "@sethu/domain";

export interface HistoryEntry {
  bookingId: string;
  state: BookingState;
  serviceName: string;
  city: string;
  /** A pre-formatted money STRING from the server, rendered verbatim. See the note below. */
  quotedTotal: string;
  createdAt: Date;
}

export interface HistoryGroups {
  active: HistoryEntry[];
  completed: HistoryEntry[];
}

// THE ONLY DATA BOUNDARY for the history list.
//
// CONTRACT GAP, worked with rather than around: `SummaryResponse` carries no technician name and no
// payment status. The plan's B1 step 4 was meant to add both, and did not — so a list row showing "Asha
// is coming" or "paid" would need a getBooking AND a getPayment per row, turning one screen into 2N+1
// requests on a customer's mobile data. The list therefore shows what the summary honestly contains:
// service, place, amount, date and state. Adding those two fields server-side is what unlocks more.
//
// `quoted_total` is a STRING here, not paise — unlike almost every other money field in the contract.
// It is rendered verbatim rather than parsed and reformatted: parsing a formatted string to reformat it
// is how a currency symbol gets doubled or a rounding rule quietly changes between screens.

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
