// The break-glass credential for the `/j/:token` link, read from the URL and NEVER stored.
//
// SLICE 2 UPDATE: this used to be the app's ONLY credential. It now serves exclusively the
// `/j/:token` ops route (`PROVIDER_ROUTES.jobLink`) — an SMS link a dispatcher can hand a technician
// whose handset cannot sign in (broken app, no account yet, borrowed phone). The routine flow is
// phone + OTP session sign-in (`features/auth/`), read from the session store. NOTHING sniffs
// `location.pathname` to choose between the two: `configureApiClient`'s `getToken` in `main.tsx`
// reads the session store, full stop. A getToken() that inspected the path raced with in-flight
// requests — the interceptor is module-level and TanStack Query does not cancel background refetches
// on navigation, so a request dispatched just before a route change could have its token resolved
// after it, attaching this route's job token to an unrelated session-authenticated call.
//
// WHY NOTHING IS PERSISTED (for this route). The break-glass link arrives by SMS and is opened on
// whatever phone is to hand — often a shared or borrowed one. Writing the token to localStorage would
// leave a live credential for a customer's booking on a device that is not the technician's,
// surviving long after the job. Reading it from the path on every request to THIS route means closing
// the tab is genuinely the end of that one job's access.
//
// WHY THIS APP IS SEPARATE FROM apps/customer. configureApiClient installs a MODULE-LEVEL request
// interceptor; a job page living inside the customer app would have to mutate that shared interceptor
// to swap tokens per route, which is exactly the shape that attaches the wrong bearer to the wrong
// request. A separate bundle gets its own module instance and the question never arises.

/** The route prefix the SMS links to. */
export const JOB_PATH_PREFIX = "/j/";

/**
 * The job token in the current URL, or null.
 *
 * Read live from `location` rather than captured once at boot, so the interceptor always uses the token
 * for the page actually being viewed.
 */
export function currentJobToken(): string | null {
  return jobTokenFromPath(globalThis.location?.pathname ?? "");
}

/** Pulled out so it is testable, and so the parsing rule lives in one place. */
export function jobTokenFromPath(pathname: string): string | null {
  if (!pathname.startsWith(JOB_PATH_PREFIX)) return null;

  // Take only the first segment: a trailing slash, or anything appended to the link by a messaging app
  // that "helpfully" adds a suffix, must not become part of the token.
  const rest = pathname.slice(JOB_PATH_PREFIX.length).split("/")[0] ?? "";
  const token = decodeURIComponent(rest).trim();

  // The backend tags these `jt_`. Checking the shape here means a malformed URL fails as a missing token
  // — a clean "this link is not valid" — rather than as a 401 that reads like the job was reassigned.
  return token.startsWith("jt_") && token.length > 3 ? token : null;
}
