import { QueryClient } from "@tanstack/react-query";

/**
 * Builds the app's QueryClient. Factored out of main.tsx (it was inline before this change) so it
 * has a name Storybook and a future test can import without also importing the boot sequence.
 */
export function createProviderQueryClient(): QueryClient {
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
      mutations: { retry: false },
    },
  });
}
