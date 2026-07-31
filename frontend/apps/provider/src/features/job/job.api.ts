import { getJobByLink, transitionBooking, signPhotoUpload, recordPhoto } from "@sethu/api-client";
import { parseBookingState, type BookingState } from "@sethu/domain";

export interface TechnicianJob {
  bookingId: string;
  state: BookingState;
  serviceName: string;
  customerName: string;
  customerPhone: string;
  address: string;
  quotedTotal: string;
  /** What the SERVER says this technician may do right now. The only source of buttons. */
  allowedActions: string[];
}

// THE ONLY DATA BOUNDARY for the job page.
//
// Every call here is authenticated by the break-glass job token, attached EXPLICITLY as that one
// call's own `Authorization` header (see `jobAuthHeaders` below) — NEVER through the global
// interceptor configured in main.tsx, which only ever attaches the SESSION token (or nothing, for a
// technician with no session) and never inspects which route is calling it. See
// `src/lib/jobToken.ts`'s file comment for why the credential has to be passed this way.
function jobAuthHeaders(jobToken: string): { Authorization: string } {
  return { Authorization: `Bearer ${jobToken}` };
}

/**
 * The job this link is for.
 *
 * `/jobs/link` takes no booking id — the link itself names the job. That is deliberate on the backend: it
 * keeps `getBooking`'s ownership rule free of any job-token special case, and it means this page cannot
 * be pointed at another booking by editing a URL.
 */
export async function fetchJob(jobToken: string): Promise<TechnicianJob | null> {
  const response = await getJobByLink({ headers: jobAuthHeaders(jobToken), throwOnError: true });
  const raw = response.data;
  const state = parseBookingState(raw?.state);
  if (!raw?.booking_id || !state) return null;

  return {
    bookingId: raw.booking_id,
    state,
    serviceName: raw.service_name ?? "",
    customerName: raw.customer_name ?? "",
    customerPhone: raw.customer_phone ?? "",
    address: [raw.line1, raw.city, raw.pincode].filter(Boolean).join(", "),
    quotedTotal: raw.quoted_total ?? "",
    allowedActions: raw.allowed_actions ?? [],
  };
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

/** Cloudinary's unsigned-upload endpoint for a cloud. Built from cloud_name — the signature response
 *  carries the credentials, not a URL. */
function uploadUrlFor(cloudName: string): string {
  return `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/image/upload`;
}

/**
 * Upload a work photo: sign → POST the bytes to Cloudinary → record.
 *
 * THE RAW FETCH IS A DELIBERATE, RECORDED EXCEPTION to the generated-client-only rule. That client
 * describes our own API; it cannot describe Cloudinary's endpoint, which is a third party. Routing the
 * bytes through our backend instead would put every photo of every job across our servers for no
 * benefit — a signed direct upload exists precisely so they do not.
 *
 * The Cloudinary POST itself carries no bearer — it authenticates with the signature the backend
 * handed back, not with the job token.
 */
export async function uploadWorkPhoto(
  jobToken: string,
  bookingId: string,
  file: Blob,
): Promise<void> {
  const signed = await signPhotoUpload({
    path: { id: bookingId },
    headers: jobAuthHeaders(jobToken),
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

  // Recorded only AFTER the bytes are stored. Recording first would leave the booking pointing at a photo
  // that does not exist — worse than no photo, because the manual-completion evidence gate would count it.
  await recordPhoto({
    path: { id: bookingId },
    headers: jobAuthHeaders(jobToken),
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
