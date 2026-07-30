import { createBooking, transitionBooking } from "@sethu/api-client";

// THE ONLY DATA BOUNDARY for placing a booking.
//
// THE TRAP THIS FILE EXISTS TO HANDLE. Confirming is TWO server calls: createBooking (which produces a
// DRAFT) and then a CONFIRM transition. createBooking accepts an Idempotency-Key; transitionBooking
// does NOT. So one tap can leave the system half-way: a booking created, not confirmed. A retry that
// naively repeated both would create a SECOND booking and dispatch two technicians to one address.
//
// The draft store therefore records the returned booking id the moment createBooking succeeds, and the
// caller resumes at CONFIRM when it is present. `placeBooking` is deliberately split into two exported
// steps rather than one convenience function, so a caller cannot accidentally repeat step one.

export interface CreatedBooking {
  bookingId: string;
}

/**
 * Step one: create the DRAFT booking.
 *
 * The Idempotency-Key is the customer's own draft — the same key for the same intent — so a retry of
 * THIS step returns the original booking rather than making another. The server now backs that with
 * Postgres rather than Redis alone, so it holds even without a cache.
 */
export async function createDraftBooking(input: {
  addressId: string;
  variantId: string;
  idempotencyKey: string;
}): Promise<CreatedBooking | null> {
  const response = await createBooking({
    body: { address_id: input.addressId, variant_id: input.variantId, quantity: 1 },
    headers: { "Idempotency-Key": input.idempotencyKey },
    throwOnError: true,
  });
  return response.data?.booking_id ? { bookingId: response.data.booking_id } : null;
}

/**
 * Step two: CONFIRM it, which is what starts the search for a technician.
 *
 * No Idempotency-Key — the operation does not accept one. Safe to retry anyway: CONFIRM is legal only
 * from DRAFT, so a second attempt on an already-confirmed booking is refused by the state machine as an
 * illegal transition rather than doing anything twice.
 */
export async function confirmBooking(bookingId: string): Promise<void> {
  await transitionBooking({
    path: { id: bookingId },
    body: { action: "CONFIRM" },
    throwOnError: true,
  });
}
