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

// Requests that carried their OWN Authorization header before this interceptor ever touched them —
// apps/provider's `/j/:token` break-glash calls (job.api.ts's `fetchJob`/`applyJobAction`/
// `uploadWorkPhoto`), which authenticate themselves per-call with a one-off job-link token rather
// than the session. Tracked with a `WeakSet<Request>` keyed on the SAME `Request` instance the
// generated client threads through both its request AND response interceptors (see
// `@hey-api/client-fetch`'s `createClient`: the request built for one is the exact object passed to
// the other, never a clone) — so `onUnauthorized` below can tell "the session died" (every OTHER
// caller, whose Authorization header this file itself attached) apart from "this one-off credential
// was already invalid" (these). A header check ALONE cannot make that distinction at response time:
// by the time any response arrives, every authenticated request has an Authorization header
// regardless of who set it.
const selfAuthenticatedRequests = new WeakSet<Request>();

/**
 * Point the generated client at the backend and attach the bearer token to every request.
 * Called once at app start (and again if the base URL changes between environments).
 *
 * IDEMPOTENT — LATENT-BUG FIX. `client.interceptors.{request,response}` are the generated client's
 * own module-level singletons, and `.use()` STACKS: a second call used to leave the FIRST call's
 * request interceptor registered too, so a request would pass through it twice. That is silently
 * catastrophic for `selfAuthenticatedRequests` above: the first interceptor already set the session
 * `Authorization` header, so the second interceptor's `request.headers.has("Authorization")` check
 * sees it, and (mis)files the request as self-authenticating — which makes the response
 * interceptor skip `onUnauthorized` for EVERY session request, not just break-glass ones. A
 * technician with a genuinely expired session would never be signed out. Not reachable today (every
 * app calls this once, at boot), but nothing stopped a second call — a test harness, a hot reload, a
 * future multi-tenant boot — from hitting it. Clearing both interceptor lists first means each call
 * registers exactly the interceptors ITS OWN options describe, never stacked on top of a previous
 * call's.
 */
export function configureApiClient({
  baseUrl,
  getToken,
  onUnauthorized,
}: ConfigureApiOptions): void {
  client.interceptors.request.clear();
  client.interceptors.response.clear();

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
      if (request.headers.has("Authorization")) {
        selfAuthenticatedRequests.add(request);
        return request;
      }
      const token = await getToken();
      if (token) {
        request.headers.set("Authorization", `Bearer ${token}`);
      }
      return request;
    });
  }

  if (onUnauthorized) {
    client.interceptors.response.use((response, request) => {
      // The response is returned UNCHANGED either way. The caller still sees its own 401 and still
      // renders whatever it renders; this only makes sure the session is torn down exactly once,
      // wherever the 401 happened to surface.
      //
      // SKIPPED for a self-authenticating (break-glass) request. Before this check, a signed-in
      // technician who tapped an expired or someone-else's `/j/:token` link would have THAT call's
      // 401 tear down their live session — `onUnauthorized` fires globally, with no way to tell a
      // one-off credential's own failure apart from "the session is gone". A dead job link must
      // fail *for that link*, not sign the technician out of the app they were already using.
      if (response.status === 401 && !selfAuthenticatedRequests.has(request)) {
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
