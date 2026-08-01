import { useCallback, useState } from "react";
import { normalizeError, type ApiError } from "@sethu/api-client";

import { confirmBooking, createDraftBooking } from "./booking.api";
import type { BookingDraft } from "./draft.store";

interface UsePlaceBookingArgs {
  draft: BookingDraft | null;
  /** Called the instant step one (createDraftBooking) succeeds, BEFORE confirmBooking runs. */
  onBookingIdCreated: (bookingId: string) => void;
  /** Called once CONFIRM has succeeded. */
  onPlaced: (bookingId: string) => void;
}

interface UsePlaceBookingResult {
  place: () => Promise<void>;
  isPlacing: boolean;
  error: ApiError | null;
}

/**
 * THE TWO-CALL RULE, out of `ConfirmScreen.tsx` so that screen reads as layout. Full rationale in
 * `booking/CLAUDE.md`: `createDraftBooking` makes a DRAFT and accepts an Idempotency-Key;
 * `confirmBooking` (the CONFIRM transition) does not. A failure between them leaves a booking
 * created but unconfirmed, so a retry that finds `draft.bookingId` already set — via
 * `onBookingIdCreated` having already fired on a previous attempt — resumes at CONFIRM rather than
 * repeating step one and dispatching two technicians to one address.
 */
export function usePlaceBooking({
  draft,
  onBookingIdCreated,
  onPlaced,
}: UsePlaceBookingArgs): UsePlaceBookingResult {
  const [isPlacing, setIsPlacing] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);

  const place = useCallback(async () => {
    if (!draft?.addressId) return;
    setIsPlacing(true);
    setError(null);

    try {
      // RESUME, don't repeat. A present bookingId means step one already succeeded — possibly on a
      // previous attempt, possibly before a crash — so go straight to CONFIRM.
      let bookingId = draft.bookingId;

      if (!bookingId) {
        const created = await createDraftBooking({
          addressId: draft.addressId,
          variantId: draft.variantId,
          // Derived from the draft, so a retry of the same intent carries the SAME key and the
          // server returns the original booking instead of making another.
          idempotencyKey: `${draft.serviceId}:${draft.variantId}:${draft.addressId}`,
        });
        if (!created) {
          setError(normalizeError(null, ""));
          return;
        }
        bookingId = created.bookingId;
        // BEFORE confirming. If CONFIRM throws, or the app dies, the next attempt must find this id
        // — otherwise it creates a second booking.
        onBookingIdCreated(bookingId);
      }

      await confirmBooking(bookingId);
      onPlaced(bookingId);
    } catch (thrown) {
      setError(normalizeError(thrown, ""));
    } finally {
      setIsPlacing(false);
    }
  }, [draft, onBookingIdCreated, onPlaced]);

  return { place, isPlacing, error };
}
