// The technician's credential, read from the URL and NEVER stored.
//
// WHY NOTHING IS PERSISTED. This link arrives by SMS and is opened on whatever phone is to hand — often
// a shared or borrowed one. Writing the token to localStorage would leave a live credential for a
// customer's booking on a device that is not the technician's, surviving long after the job. Reading it
// from the path on every request means closing the tab is genuinely the end of the session.
//
// WHY THIS APP IS SEPARATE FROM apps/customer. configureApiClient installs a MODULE-LEVEL request
// interceptor. A job page living inside the customer app would have to mutate that shared interceptor to
// swap a session token for a URL token — and a global that one route reassigns is exactly the shape that
// attaches the wrong bearer to the wrong request. A separate bundle gets its own module instance and the
// question never arises.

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
