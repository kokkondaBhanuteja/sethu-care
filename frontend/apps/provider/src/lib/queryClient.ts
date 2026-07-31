import { MutationCache, QueryClient } from "@tanstack/react-query";
import { normalizeError, type ApiError } from "@sethu/api-client";

export interface ProviderQueryClientHooks {
  /**
   * Surfaced to the technician once, wherever this app shows transient messages (`Toaster.tsx`).
   * Reads render their own failure through `QueryBoundary`; a failed WRITE has no such home — the
   * screen the technician is looking at did not change — so the availability switch (the first
   * mutation in this app) and every one after it get a toast from here rather than each owning one.
   */
  onMutationError?: (error: ApiError) => void;
}

/**
 * Builds the app's QueryClient. Factored out of main.tsx (it was inline before this change) so it
 * has a name Storybook and a future test can import without also importing the boot sequence.
 */
export function createProviderQueryClient(hooks: ProviderQueryClientHooks = {}): QueryClient {
  const { onMutationError } = hooks;
  return new QueryClient({
    defaultOptions: {
      queries: {
        // A job link does not expire under the technician mid-visit; a 401 here means the session
        // or the job itself was reassigned. Retrying repeatedly only delays telling them.
        retry: 1,
        // The technician backgrounds this constantly — to call the customer, to read an SMS.
        // Coming back is exactly when the day's state is worth re-reading.
        refetchOnWindowFocus: true,
      },
      // Never silently repeat a mutation — the availability switch already handles its own retry
      // decision (there is none: it rolls back and lets the technician tap again).
      mutations: { retry: false },
    },
    mutationCache: onMutationError
      ? new MutationCache({
          onError: (thrown) => {
            onMutationError(normalizeError(thrown, "That didn't go through. Please try again."));
          },
        })
      : undefined,
  });
}
