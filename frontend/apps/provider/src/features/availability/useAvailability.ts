import { useCallback } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { tapFeedback } from "@sethu/core";

import type { TechnicianStanding } from "../../lib/technicianStanding";
import { AVAILABILITY_QUERY_KEYS } from "./availability.constants";
import { fetchAvailability, postAvailability, type AvailabilityData } from "./availability.api";

export interface AvailabilityState {
  online: boolean;
  standing: TechnicianStanding;
  /** A toggle is in flight, OR the current state has not loaded yet. Both mean "do not let the
   *  technician act on a guess" — see AvailabilitySwitch.tsx, which disables on this. */
  isPending: boolean;
  setOnline: (next: boolean) => void;
}

/**
 * The technician's own online/offline switch: owns GET /me/profile's `online`+`standing` and POST
 * /me/availability.
 *
 * Optimistic, with rollback on failure — a technician who taps the switch expects it to move
 * immediately, not after a round trip, and a write that fails should leave the switch exactly where
 * it was rather than stuck on a guess the server rejected. The toast itself is NOT this hook's job:
 * `lib/queryClient.ts`'s app-wide `MutationCache.onError` shows one for every failed mutation in
 * this app, keyed off `error.code` (never `error.message`) — this hook only undoes the optimistic
 * write.
 */
export function useAvailability(): AvailabilityState {
  const queryClient = useQueryClient();

  const availability = useQuery({
    queryKey: AVAILABILITY_QUERY_KEYS.profile,
    queryFn: fetchAvailability,
  });

  const mutation = useMutation({
    mutationFn: postAvailability,
    onMutate: async (nextOnline) => {
      await queryClient.cancelQueries({ queryKey: AVAILABILITY_QUERY_KEYS.profile });
      const previous = queryClient.getQueryData<AvailabilityData>(AVAILABILITY_QUERY_KEYS.profile);
      queryClient.setQueryData<AvailabilityData>(AVAILABILITY_QUERY_KEYS.profile, (current) =>
        current ? { ...current, online: nextOnline } : current,
      );
      return { previous };
    },
    onError: (_thrown, _nextOnline, context) => {
      if (context?.previous) {
        queryClient.setQueryData(AVAILABILITY_QUERY_KEYS.profile, context.previous);
      }
    },
    // Re-syncs with the server regardless of outcome — the optimistic value and the rollback are
    // both guesses; the next real read is the truth.
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: AVAILABILITY_QUERY_KEYS.profile });
    },
    // One of the three moments that earns a haptic (@sethu/core's src/native/haptics.ts) — gated on
    // the SERVER-CONFIRMED value, not the optimistic one, and only in the "going online" direction:
    // going offline is always allowed and needs no confirmation a technician would notice missing.
    onSuccess: (confirmedOnline) => {
      if (confirmedOnline) void tapFeedback("light");
    },
  });

  const setOnline = useCallback((next: boolean) => mutation.mutate(next), [mutation]);

  return {
    online: availability.data?.online ?? false,
    standing: availability.data?.standing ?? "ACTIVE",
    isPending: mutation.isPending || availability.data === undefined,
    setOnline,
  };
}
