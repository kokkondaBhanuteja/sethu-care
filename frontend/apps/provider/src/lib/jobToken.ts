// The break-glass credential for the `/j/:token` route (`PROVIDER_ROUTES.jobLink`) — an SMS link a
// dispatcher can hand a technician whose handset cannot sign in (broken app, no account yet,
// borrowed phone).
//
// IT IS PASSED EXPLICITLY, PER REQUEST — NEVER through the global interceptor. `App.tsx`'s route
// element for `PROVIDER_ROUTES.jobLink` reads it via react-router's `useParams()` (the param for the
// route THAT COMPONENT is mounted on, resolved once per render — not a global re-read at fetch time)
// and passes it into `JobScreen` as an explicit `{ mode: "jobToken", token }` credential prop (see
// `features/job/JobScreen.tsx`'s `JobScreenCredential`). Since Task 13 gave this app a second,
// session-authenticated route (`/jobs/:bookingId`, read by `pages/JobPage.tsx`'s own `useParams()`
// instead), `JobScreen` no longer reads a route param itself at all — it only ever acts on whichever
// credential its caller decided on, explicitly, before it ever renders. Every
// `features/job/job.api.ts` call for this mode still attaches the token as that one request's own
// `Authorization` header. `main.tsx`'s `getToken` never returns this value and never inspects the
// URL — it only ever returns the session store's token (or null), exactly as it does for every other
// route in this app.
//
// Doing it any other way would resurrect the race this design replaced: a `getToken()` that read
// `location.pathname` could resolve AFTER a route change, on a request dispatched moments before it,
// attaching the wrong bearer to the wrong call. Reading the param once, at the point each request is
// built, and passing it as that request's own header closes that off by construction.
// `@sethu/api-client`'s `configureApiClient` interceptor cooperates with this: it now leaves an
// already-set `Authorization` header alone rather than overwriting it with the session token, so this
// explicit header wins even for a technician who ALSO happens to have an active session.
//
// WHY NOTHING IS PERSISTED. This link arrives by SMS and is opened on whatever phone is to hand —
// often a shared or borrowed one. Writing the token to localStorage would leave a live credential
// for a customer's booking on a device that is not the technician's, surviving long after the job.
//
// WHY THIS APP IS SEPARATE FROM apps/customer. configureApiClient installs a MODULE-LEVEL request
// interceptor; a job page living inside the customer app would have to mutate that shared
// interceptor to swap tokens per route, which is exactly the shape that attaches the wrong bearer to
// the wrong request. A separate bundle gets its own module instance and the question never arises.

/**
 * The backend tags every job-link token `jt_`. Checked before a request goes out so a malformed or
 * missing token fails as a clean "this link is not valid" rather than a 401 that reads like the job
 * was reassigned.
 */
export function isValidJobToken(token: string | null | undefined): token is string {
  return typeof token === "string" && token.startsWith("jt_") && token.length > 3;
}
