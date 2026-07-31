# packages/api-client (@sethu/api-client)

Scope: The typed HTTP client GENERATED from backend/api/openapi.yaml via @hey-api/openapi-ts. src/generated/** is machine-owned.
Purpose: The only HTTP layer — apps call generated SDK functions through feature .api.ts wrappers; configureApiClient({ baseUrl, getToken, onUnauthorized }) wires base URL, bearer token and session teardown once per app.

`onUnauthorized` fires on any 401 and is where an app clears its token and routes to sign-in. It
lives on the shared interceptor because the alternative is every screen and hook remembering to
check for 401 and one of them forgetting — which shows the user a blank screen instead of a login
prompt. It returns the response UNCHANGED and swallows a throwing handler, so a router that is not
mounted yet cannot turn an ordinary expired session into an unhandled rejection.

`getToken`'s interceptor sets `Authorization` only when the outgoing request does not already carry
one. That is not path-sniffing — the interceptor still never inspects anything about the request
beyond that one header's presence — but it is what lets a single call authenticate itself with a
credential other than `getToken`'s (apps/provider's `/j/:token` break-glass route: no session exists
to read, so `features/job/job.api.ts` attaches its own job-link token via the per-request `headers`
option, and this interceptor leaves it alone rather than overwriting it with the session token, even
if one happens to be active). Every other caller in every app never sets this header itself, so the
check changes nothing for them; see `apps/provider/src/lib/jobToken.ts` for the consuming side and
`apps/provider/src/features/job/job.api.test.ts` for the regression test.

Contents: openapi-ts.config.ts (input: ../../../backend/api/openapi.yaml), src/index.ts (configureApiClient + public re-exports), src/apiError.ts (hand-written), src/generated/ (NEVER hand-edited).

`apiError.ts` is the one error shape for every app: `normalizeError` narrows anything thrown at a
trust boundary into an `ApiError` so no screen branches on `unknown`, and `retryable` decides
whether a Retry button can honestly be offered. It sits OUTSIDE src/generated, so the drift guard is
unaffected. It moved here from apps/admin; that path keeps a re-export because 39 console files
import it.

Business logic: none — transport plus error narrowing. No retries, no caching (TanStack Query owns those per app).
Dependencies: the generated fetch client (self-contained).
Boundaries: NEVER hand-edit src/generated (CI drift guard enforces); contract changes start in the Go backend → make openapi → pnpm api:generate, same PR. Apps must not import generated internals beyond the package exports.
Impacted modules: every data call in every app; regenerating after a breaking backend change ripples type errors outward (that's the point).
