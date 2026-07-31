// Public surface of the generated API client. Everything under ./generated is produced by
// @hey-api/openapi-ts from the backend contract and is never hand-edited; this file adds the one
// bit of hand-written glue — configuring the base URL and attaching the JWT — and re-exports the
// typed SDK, the DTO types, and the TanStack Query options/mutations for the apps to consume.

export * from "./generated/types.gen";
export * from "./generated/sdk.gen";
export * from "./generated/@tanstack/react-query.gen";
export { client } from "./generated/client.gen";

// One error shape for every app. Lives here rather than in an app so the customer, provider and
// admin surfaces all narrow a thrown `unknown` identically — an error type that differs per app is
// an error type each app has to re-learn.
export {
  API_ERROR_CODES,
  apiError,
  isApiError,
  normalizeError,
  type ApiError,
  type ApiErrorCode,
} from "./apiError";

import { client } from "./generated/client.gen";

export interface ConfigureApiOptions {
  /** Backend base URL, e.g. https://api.sethucare.in — RN has no page origin, so it is explicit. */
  baseUrl: string;
  /** Returns the current JWT (from expo-secure-store), or null when signed out. */
  getToken?: () => string | null | Promise<string | null>;
  /**
   * Called when the backend answers 401 — the session is gone (expired, revoked, or the user was
   * deactivated). The app clears its stored token and routes to sign-in.
   *
   * It belongs here, on the one interceptor every request already passes through, because the
   * alternative is every screen and every hook remembering to check for 401 and one of them
   * forgetting — which shows the customer an empty screen instead of a login prompt.
   *
   * Deliberately fire-and-forget: it must not be able to change the response, and a throwing
   * handler must not turn a clean 401 into an unrelated crash.
   */
  onUnauthorized?: () => void;
}

/** Point the generated client at the backend and attach the bearer token to every request.
 *  Called once at app start (and again if the base URL changes between environments). */
export function configureApiClient({
  baseUrl,
  getToken,
  onUnauthorized,
}: ConfigureApiOptions): void {
  // `ngrok-skip-browser-warning` bypasses ngrok-free's interstitial when tunnelling a local backend
  // to a device for testing. Only send it when the base URL is actually an ngrok tunnel — in a
  // browser (the admin console) this custom header would otherwise force a CORS preflight the backend
  // doesn't allow, blocking every request.
  const headers = baseUrl.includes("ngrok") ? { "ngrok-skip-browser-warning": "true" } : {};
  client.setConfig({ baseUrl, headers });

  if (getToken) {
    client.interceptors.request.use(async (request) => {
      // A caller that already set its OWN Authorization header wins. That is not path-sniffing —
      // it never inspects the request at all beyond checking whether this one field is already
      // present — but it is what lets a single call authenticate itself with a credential other
      // than the session token: apps/provider's `/j/:token` break-glass route has no session to
      // read and attaches its one-off job-link token directly as that call's `headers` option (see
      // apps/provider/src/features/job/job.api.ts). Every other caller in every app never sets this
      // header itself, so this check changes nothing for them.
      if (request.headers.has("Authorization")) return request;
      const token = await getToken();
      if (token) {
        request.headers.set("Authorization", `Bearer ${token}`);
      }
      return request;
    });
  }

  if (onUnauthorized) {
    client.interceptors.response.use((response) => {
      // The response is returned UNCHANGED either way. The caller still sees its own 401 and still
      // renders whatever it renders; this only makes sure the session is torn down exactly once,
      // wherever the 401 happened to surface.
      if (response.status === 401) {
        try {
          onUnauthorized();
        } catch {
          // Swallowed on purpose. A handler that throws — a router that is not mounted yet, say —
          // must not convert an ordinary expired session into an unhandled rejection with a
          // misleading stack.
        }
      }
      return response;
    });
  }
}
