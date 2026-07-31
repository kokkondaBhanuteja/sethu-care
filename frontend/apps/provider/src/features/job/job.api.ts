import {
  getBooking,
  getJobByLink,
  recordPhoto,
  signPhotoUpload,
  transitionBooking,
} from "@sethu/api-client";

import { toJobFromBooking, toJobFromLink } from "./job.api.map";

export type { TechnicianJob } from "./job.api.map";

// THE ONLY DATA BOUNDARY for the job page, in EITHER mode it can be mounted in.
//
// TWO CREDENTIALS, NEVER INFERRED. `/j/:token` (break-glass) has no session — every call below for
// that route attaches the job-link token EXPLICITLY, as that one call's own `Authorization` header
// (`jobAuthHeaders`), exactly as before this change. `/jobs/:bookingId` (session) has a real
// technician session — its calls set NO header of their own at all, so `configureApiClient`'s global
// interceptor (main.tsx) attaches the SESSION token, the same way every other route in this app
// already works. Nothing in this file inspects a URL or a route to decide which of these two shapes
// to use — the caller (`JobScreen`, given an explicit `credential` prop by whichever route mounted
// it) always calls the function for the mode it already knows it is in. See
// `packages/api-client/src/index.ts`'s interceptor comment and `../../lib/jobToken.ts` for why this
// split exists at all — a `getToken()` that read `location.pathname` once broke `/j/:token` silently
// (commit `dc91db0`), 401ing every request while still compiling, routing and typechecking.

function jobAuthHeaders(jobToken: string): { Authorization: string } {
  return { Authorization: `Bearer ${jobToken}` };
}

// ---------------------------------------------------------------------------------------------
// Break-glass (`/j/:token`) — UNCHANGED signatures. `job.api.test.ts` pins these against the real
// `configureApiClient` interceptor; do not rename or reshape without updating that test's intent.
// ---------------------------------------------------------------------------------------------

/**
 * The job this link is for.
 *
 * `/jobs/link` takes no booking id — the link itself names the job. That is deliberate on the backend: it
 * keeps `getBooking`'s ownership rule free of any job-token special case, and it means this page cannot
 * be pointed at another booking by editing a URL.
 */
export async function fetchJob(jobToken: string) {
  const response = await getJobByLink({ headers: jobAuthHeaders(jobToken), throwOnError: true });
  return toJobFromLink(response.data);
}

/**
 * Drive the job forward. The token scopes this to its own booking; another id returns 403.
 *
 * `code` carries the customer's OTP for VERIFY_START and VERIFY_COMPLETION. The backend REQUIRES it
 * from anyone who is not the customer — the customer attests in their own app, everyone else proves
 * they were told the code. Omitted for every other action, which takes none.
 */
export async function applyJobAction(
  jobToken: string,
  bookingId: string,
  action: string,
  code?: string,
): Promise<void> {
  await transitionBooking({
    path: { id: bookingId },
    body: { action, ...(code ? { code } : {}) },
    headers: jobAuthHeaders(jobToken),
    throwOnError: true,
  });
}

/** Upload a work photo for the break-glass route — see `uploadPhoto` below for the shared flow. */
export function uploadWorkPhoto(jobToken: string, bookingId: string, file: Blob): Promise<void> {
  return uploadPhoto(bookingId, file, jobAuthHeaders(jobToken));
}

// ---------------------------------------------------------------------------------------------
// Session (`/jobs/:bookingId`) — no token parameter at all. There is nothing to pass: the session
// token is not this file's to know, only `configureApiClient`'s interceptor's.
// ---------------------------------------------------------------------------------------------

/**
 * The booking this technician is assigned to, read via the session — `GET /bookings/{id}`, which the
 * backend authorises for the assigned technician as well as the customer (`booking.Service.GetFor`/
 * `DetailFor`). It now carries `customer_name`/`customer_phone` for the assigned technician too
 * (commit `c13453b`) — see `job.api.map.ts`'s `toJobFromBooking` for the fixed regression this used
 * to be and why surfacing those fields here is not a new exposure.
 */
export async function fetchJobForSession(bookingId: string) {
  const response = await getBooking({ path: { id: bookingId }, throwOnError: true });
  return toJobFromBooking(response.data);
}

/** The session-route equivalent of `applyJobAction` — same transition, no job-link header. */
export async function applySessionJobAction(
  bookingId: string,
  action: string,
  code?: string,
): Promise<void> {
  await transitionBooking({
    path: { id: bookingId },
    body: { action, ...(code ? { code } : {}) },
    throwOnError: true,
  });
}

/** The session-route equivalent of `uploadWorkPhoto` — see `uploadPhoto` below for the shared flow. */
export function uploadSessionWorkPhoto(bookingId: string, file: Blob): Promise<void> {
  return uploadPhoto(bookingId, file);
}

// ---------------------------------------------------------------------------------------------
// Shared photo-upload flow. Identical for both modes except for whether a header is attached, so it
// is factored once and each mode's exported function above supplies (or omits) that one argument.
// ---------------------------------------------------------------------------------------------

/** Cloudinary's unsigned-upload endpoint for a cloud. Built from cloud_name — the signature response
 *  carries the credentials, not a URL. */
function uploadUrlFor(cloudName: string): string {
  return `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/image/upload`;
}

/**
 * Sign → POST the bytes to Cloudinary → record. `headers` is the ONE thing that differs between the
 * break-glass and session callers above; omitted entirely for the session route so
 * `configureApiClient`'s interceptor is what attaches a bearer, never this function guessing one.
 *
 * THE RAW FETCH IS A DELIBERATE, RECORDED EXCEPTION to the generated-client-only rule. That client
 * describes our own API; it cannot describe Cloudinary's endpoint, which is a third party. Routing the
 * bytes through our backend instead would put every photo of every job across our servers for no
 * benefit — a signed direct upload exists precisely so they do not.
 *
 * The Cloudinary POST itself carries no bearer — it authenticates with the signature the backend
 * handed back, not with the job token or the session.
 */
async function uploadPhoto(
  bookingId: string,
  file: Blob,
  headers?: { Authorization: string },
): Promise<void> {
  const signed = await signPhotoUpload({
    path: { id: bookingId },
    headers,
    throwOnError: true,
  });
  const credentials = signed.data;

  if (!credentials?.cloud_name || !credentials.signature || !credentials.api_key) {
    // Cloudinary is unconfigured server-side. Fail with something a technician can act on rather than
    // letting an undefined URL become a confusing network error.
    throw new Error("Photo upload is not configured.");
  }

  const form = new FormData();
  form.append("file", file);
  form.append("api_key", credentials.api_key);
  form.append("signature", credentials.signature);
  if (credentials.timestamp !== undefined) form.append("timestamp", String(credentials.timestamp));
  if (credentials.folder) form.append("folder", credentials.folder);

  const response = await fetch(uploadUrlFor(credentials.cloud_name), {
    method: "POST",
    body: form,
  });
  if (!response.ok) throw new Error("The photo could not be uploaded.");

  const result = (await response.json()) as {
    secure_url?: string;
    public_id?: string;
    signature?: string;
    version?: number;
  };
  if (!result.secure_url) throw new Error("The upload returned no URL.");

  // Recorded only AFTER the bytes are stored. Recording first would leave the booking pointing at a
  // photo that does not exist — worse than no photo, because the manual-completion evidence gate
  // would count it.
  await recordPhoto({
    path: { id: bookingId },
    headers,
    body: {
      secure_url: result.secure_url,
      public_id: result.public_id ?? "",
      // Echoed back so the backend can verify the upload was the one it signed, rather than trusting a
      // URL the client claims.
      signature: result.signature ?? "",
      version: result.version === undefined ? "" : String(result.version),
      kind: "WORK",
    },
    throwOnError: true,
  });
}
