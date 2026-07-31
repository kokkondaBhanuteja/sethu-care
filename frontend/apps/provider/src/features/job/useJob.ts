import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { normalizeError, type ApiError } from "@sethu/api-client";
import { tapFeedback } from "@sethu/core";

import { isValidJobToken } from "../../lib/jobToken";
import { downscaleImage } from "./downscale";
import {
  applyJobAction,
  applySessionJobAction,
  fetchJob,
  fetchJobForSession,
  uploadSessionWorkPhoto,
  uploadWorkPhoto,
  type TechnicianJob,
} from "./job.api";
import type { OtpPurpose } from "./OtpSheet";

const JOB_QUERY_KEY = ["job"] as const;

/**
 * Which credential authenticates THIS mount of the screen, and how it was obtained.
 *
 * This is the ONE explicit parameter this whole design turns on. It is never inferred here, or
 * anywhere downstream in `job.api.ts` — it is built by whichever route component is actually
 * mounted on the matching route, from that route's OWN params, and handed to `JobScreen` (which
 * passes it straight through to this hook) as a plain prop:
 *   - `pages/JobPage.tsx` (mounted on `PROVIDER_ROUTES.jobPattern`, `/jobs/:bookingId`) reads
 *     `bookingId` via its own `useParams()` and passes `{ mode: "session", bookingId }`.
 *   - `App.tsx`'s break-glass route element (mounted on `PROVIDER_ROUTES.jobLink`, `/j/:token`)
 *     reads `token` via its own `useParams()` and passes `{ mode: "jobToken", token }`.
 *
 * Neither call site reads `location.pathname` to decide anything — each is registered directly on
 * one route, so its own `useParams()` can only ever resolve the param for the route it is mounted
 * on. See `../../lib/jobToken.ts`'s file comment for why this matters: a `getToken()` that inspected
 * the URL used to attach the wrong bearer to a request dispatched moments before a navigation.
 */
export type JobScreenCredential =
  { mode: "session"; bookingId: string } | { mode: "jobToken"; token: string };

export interface UseJobResult {
  hasValidCredential: boolean;
  job: TechnicianJob | null | undefined;
  isPending: boolean;
  isError: boolean;
  error: ApiError | null;
  isBusy: boolean;
  photoCount: number;
  otpPurpose: OtpPurpose | null;
  otpRejected: boolean;
  openOtp: (purpose: OtpPurpose) => void;
  closeOtp: () => void;
  act: (action: string, code?: string) => void;
  uploadPhoto: (file: File) => void;
}

/**
 * The job screen's data: the query, the two mutations (act, upload), and the OTP sheet's own state.
 * Factored out of `JobScreen.tsx` so that component stays render-only and under this app's `.tsx`
 * line cap — this file carries every credential-mode branch; `JobScreen.tsx` carries none.
 */
export function useJob(credential: JobScreenCredential): UseJobResult {
  const queryClient = useQueryClient();
  const [photoCount, setPhotoCount] = useState(0);
  const [error, setError] = useState<ApiError | null>(null);
  const [otpPurpose, setOtpPurpose] = useState<OtpPurpose | null>(null);
  const [otpRejected, setOtpRejected] = useState(false);

  // The break-glass credential still gets its own up-front format check, exactly as before slice
  // 2 — a malformed token never reaches the network. The session route has nothing equivalent to
  // check: react-router only matches `/jobs/:bookingId` at all when that segment is non-empty.
  const hasValidCredential =
    credential.mode === "session"
      ? credential.bookingId.length > 0
      : isValidJobToken(credential.token);

  const job = useQuery({
    queryKey:
      credential.mode === "session"
        ? [...JOB_QUERY_KEY, "session", credential.bookingId]
        : [...JOB_QUERY_KEY, "link", credential.token],
    // `enabled` guards the fetch; the `hasValidCredential` fallback below is for TypeScript, which
    // cannot see that this closure never runs unless the query is enabled.
    queryFn: () =>
      credential.mode === "session"
        ? fetchJobForSession(credential.bookingId)
        : fetchJob(hasValidCredential ? credential.token : ""),
    enabled: hasValidCredential,
  });

  const refresh = () => void queryClient.invalidateQueries({ queryKey: JOB_QUERY_KEY });

  const act = useMutation({
    mutationFn: (input: { action: string; code?: string }) =>
      credential.mode === "session"
        ? applySessionJobAction(job.data?.bookingId ?? "", input.action, input.code)
        : applyJobAction(credential.token, job.data?.bookingId ?? "", input.action, input.code),
    onSuccess: (_data, input) => {
      setError(null);
      // Close the sheet only on success. A rejected code must leave it open, or the technician has to
      // reopen it to try again while the customer is still reading the digits out.
      setOtpPurpose(null);
      setOtpRejected(false);
      refresh();
      // One of the three moments that earns a haptic (@sethu/core's src/native/haptics.ts) — VERIFY_
      // COMPLETION is the action that actually moves the booking to COMPLETED (see job.api.map.ts /
      // the booking state machine's IN_PROGRESS → AWAITING_COMPLETION → COMPLETED chain); DEPART,
      // ARRIVE, REQUEST_COMPLETION and VERIFY_START are steps along the way, not the finish.
      if (input.action === "VERIFY_COMPLETION") void tapFeedback("success");
    },
    onError: (thrown, input) => {
      setError(normalizeError(thrown, ""));
      if (input.code) setOtpRejected(true);
    },
  });

  const upload = useMutation({
    mutationFn: async (file: File) => {
      // Shrink BEFORE uploading. See downscale.ts — this is the difference between a technician on a
      // weak connection finishing the upload and giving up on it.
      const shrunk = await downscaleImage(file);
      if (credential.mode === "session") {
        await uploadSessionWorkPhoto(job.data?.bookingId ?? "", shrunk);
      } else {
        await uploadWorkPhoto(credential.token, job.data?.bookingId ?? "", shrunk);
      }
    },
    onSuccess: () => {
      setError(null);
      setPhotoCount((count) => count + 1);
    },
    onError: (thrown) => setError(normalizeError(thrown, "")),
  });

  return {
    hasValidCredential,
    job: job.data,
    isPending: job.isPending,
    isError: job.isError,
    error,
    isBusy: act.isPending || upload.isPending,
    photoCount,
    otpPurpose,
    otpRejected,
    openOtp: (purpose) => {
      setOtpRejected(false);
      setOtpPurpose(purpose);
    },
    closeOtp: () => {
      setOtpPurpose(null);
      setOtpRejected(false);
    },
    act: (action, code) => act.mutate({ action, code }),
    uploadPhoto: (file) => upload.mutate(file),
  };
}
