import { QueryClient, MutationCache } from "@tanstack/react-query";
import { API_ERROR_CODES, normalizeError, type ApiError } from "@sethu/api-client";

// Deliberately NOT promoted to a shared package alongside apiError: polling policy is genuinely
// per-app. The console refetches on window focus because an operator scanning a queue must never
// read a stale row; this app must not, because the live-booking screen drives its own interval and
// a focus refetch on top of it doubles the request rate on a customer's mobile data.

/** Query keys live with their feature; these are the app-wide ones only. */
export const APP_QUERY_KEYS = {
  session: ["session"] as const,
} as const;

/**
 * Catalog and account data change on the order of days, so 60s costs nothing and makes tab switches
 * instant. Anything genuinely live — a booking in flight — sets its own `staleTime` and interval;
 * see the live-booking hook, whose whole job is that policy.
 */
const STALE_TIME_MS = 60_000;
const MAX_RETRIES = 2;

function shouldRetry(failureCount: number, thrown: unknown): boolean {
  const error = normalizeError(thrown, "Request failed.");
  if (!error.retryable) return false;
  // A 401 has already triggered session teardown in configureApiClient's onUnauthorized hook.
  // Retrying only delays the trip to sign-in behind two more round trips.
  if (error.code === API_ERROR_CODES.unauthorized) return false;
  return failureCount < MAX_RETRIES;
}

export interface QueryClientHooks {
  /**
   * Surfaced to the customer once, wherever the app shows transient messages. Reads render their
   * own failure through ErrorState; a failed WRITE has no such home, because the screen the
   * customer is looking at did not change.
   */
  onMutationError: (error: ApiError) => void;
}

export function createQueryClient({ onMutationError }: QueryClientHooks): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: STALE_TIME_MS,
        retry: shouldRetry,
        // OFF, unlike the console. Returning to the app is handled explicitly by the live screen's
        // resume hook, which knows whether this booking is still worth polling; a blanket focus
        // refetch would also fire for terminal bookings nobody is waiting on.
        refetchOnWindowFocus: false,
        refetchOnReconnect: true,
      },
      mutations: {
        // Never silently repeat a mutation: these create bookings and confirm that work happened.
        retry: false,
      },
    },
    mutationCache: new MutationCache({
      onError: (thrown) => {
        onMutationError(normalizeError(thrown, "That didn't go through. Please try again."));
      },
    }),
  });
}
