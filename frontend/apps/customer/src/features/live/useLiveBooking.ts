import { useCallback, useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getBooking, transitionBooking } from "@sethu/api-client";

import { useAppResume } from "./useAppResume";
import { isStale, pollIntervalFor } from "./usePollInterval";
import { toLiveBooking } from "./live.api.map";
import type { LiveBooking } from "./live.types";

/** Drives the visible countdown. One second is the smallest tick the customer can perceive. */
const CLOCK_TICK_MS = 1000;

export const LIVE_QUERY_KEYS = {
  booking: (bookingId: string) => ["live", "booking", bookingId] as const,
};

export interface LiveBookingState {
  booking: LiveBooking | null;
  /** Re-rendered every second so the countdown moves without the booking being refetched. */
  now: Date;
  isLoading: boolean;
  isError: boolean;
  error: unknown;
  isStale: boolean;
  isActing: boolean;
  refresh: () => void;
  act: (action: "CANCEL" | "VERIFY_START" | "VERIFY_COMPLETION") => void;
}

export function useLiveBooking(bookingId: string): LiveBookingState {
  const queryClient = useQueryClient();
  const [now, setNow] = useState(() => new Date());

  const query = useQuery({
    queryKey: LIVE_QUERY_KEYS.booking(bookingId),
    queryFn: async () => {
      const response = await getBooking({ path: { id: bookingId }, throwOnError: true });
      return response.data ? toLiveBooking(response.data) : null;
    },
    enabled: bookingId.length > 0,
    // The interval is recomputed from the CURRENT data on every tick, so a booking that reaches a
    // terminal state stops polling itself without anything else having to notice.
    refetchInterval: ({ state }) =>
      pollIntervalFor({
        state: state.data?.state ?? "DRAFT",
        stateSince: state.data?.stateSince ?? null,
        now: new Date(),
      }),
    // OFF. A screen left open in a pocket must not poll all through the job on mobile data; useAppResume
    // below refetches when the customer actually comes back.
    refetchIntervalInBackground: false,
    // This screen is the live view — anything cached is by definition out of date.
    staleTime: 0,
  });

  const refresh = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: LIVE_QUERY_KEYS.booking(bookingId) });
  }, [queryClient, bookingId]);

  useAppResume(refresh);

  // A separate one-second clock, deliberately NOT a faster poll. The countdown has to move every second;
  // the booking does not change every second, and conflating the two would mean sixty requests a minute
  // to animate a number the client can already compute.
  useEffect(() => {
    const interval = setInterval(() => setNow(new Date()), CLOCK_TICK_MS);
    return () => clearInterval(interval);
  }, []);

  const transition = useMutation({
    mutationFn: async (action: string) => {
      await transitionBooking({
        path: { id: bookingId },
        body: {
          action,
          // Pin the version we read. If the booking moved under us — dispatch assigned someone between
          // the render and the tap — the server refuses with a conflict instead of applying the action to
          // a booking that is no longer the one the customer was looking at.
          ...(query.data ? { version: query.data.version } : {}),
        },
        throwOnError: true,
      });
    },
    // Refetch either way: on success to pick up the new state, and on failure because the most likely
    // failure IS a version conflict, which means the screen is out of date and showing the truth is the
    // only useful response.
    onSettled: () => refresh(),
  });

  const interval = pollIntervalFor({
    state: query.data?.state ?? "DRAFT",
    stateSince: query.data?.stateSince ?? null,
    now,
  });

  return {
    booking: query.data ?? null,
    now,
    isLoading: query.isPending,
    isError: query.isError,
    error: query.error,
    isStale: isStale(interval, query.dataUpdatedAt, now.getTime()),
    isActing: transition.isPending,
    refresh,
    act: (action) => transition.mutate(action),
  };
}
