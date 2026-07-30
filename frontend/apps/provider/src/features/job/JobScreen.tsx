import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { normalizeError, type ApiError } from "@sethu/api-client";
import { useTranslation } from "@sethu/i18n";
import { Skeleton } from "@sethu/ui-web";

import { JobBody } from "./JobBody";
import { OtpSheet, type OtpPurpose } from "./OtpSheet";
import { applyJobAction, fetchJob, uploadWorkPhoto } from "./job.api";
import { downscaleImage } from "./downscale";

const JOB_QUERY_KEY = ["job"] as const;

/**
 * The technician's whole app: one job, opened from an SMS link.
 *
 * There is no navigation, no menu and no account. The link IS the session, and everything the technician
 * needs for this visit is on this one screen.
 */
export function JobScreen() {
  const { t } = useTranslation("jobs");
  const queryClient = useQueryClient();
  const fileInput = useRef<HTMLInputElement>(null);
  const [photoCount, setPhotoCount] = useState(0);
  const [error, setError] = useState<ApiError | null>(null);
  const [otpPurpose, setOtpPurpose] = useState<OtpPurpose | null>(null);
  const [otpRejected, setOtpRejected] = useState(false);

  const job = useQuery({ queryKey: JOB_QUERY_KEY, queryFn: fetchJob });

  const refresh = () => void queryClient.invalidateQueries({ queryKey: JOB_QUERY_KEY });

  const act = useMutation({
    mutationFn: (input: { action: string; code?: string }) =>
      applyJobAction(job.data?.bookingId ?? "", input.action, input.code),
    onSuccess: () => {
      setError(null);
      // Close the sheet only on success. A rejected code must leave it open, or the technician has to
      // reopen it to try again while the customer is still reading the digits out.
      setOtpPurpose(null);
      setOtpRejected(false);
      refresh();
    },
    onError: (thrown, input) => {
      setError(normalizeError(thrown, ""));
      if (input.code) setOtpRejected(true);
    },
  });

  const upload = useMutation({
    mutationFn: async (file: File) => {
      // Shrink BEFORE uploading. See downscale.ts — this is the difference between a technician on a weak
      // connection finishing the upload and giving up on it.
      const shrunk = await downscaleImage(file);
      await uploadWorkPhoto(job.data?.bookingId ?? "", shrunk);
    },
    onSuccess: () => {
      setError(null);
      setPhotoCount((count) => count + 1);
    },
    onError: (thrown) => setError(normalizeError(thrown, "")),
  });

  if (job.isPending) return <JobSkeleton />;

  if (job.isError || !job.data) {
    // ONE MESSAGE FOR EVERY FAILURE, matching the backend's own choice: an unknown, revoked, expired or
    // reassigned link all resolve to the same refusal, because telling an unauthenticated caller which
    // one it was lets them probe for live tokens.
    return (
      <main className="flex min-h-dvh flex-col items-center justify-center gap-2 p-6 text-center">
        <p className="text-base font-semibold text-ink">{t("list.empty")}</p>
        <p className="max-w-xs text-sm text-muted">{t("photos.error")}</p>
      </main>
    );
  }

  return (
    <main className="min-h-dvh bg-canvas">
      <JobBody
        job={job.data}
        onAction={(action) => act.mutate({ action })}
        onVerifyWithCode={(purpose) => {
          setOtpRejected(false);
          setOtpPurpose(purpose);
        }}
        onPickPhoto={() => fileInput.current?.click()}
        isBusy={act.isPending || upload.isPending}
        photoCount={photoCount}
      />

      {error ? (
        <p role="alert" className="px-4 pb-4 text-center text-sm text-danger-fg">
          {t("photos.error")}
        </p>
      ) : null}

      <OtpSheet
        purpose={otpPurpose}
        onClose={() => {
          setOtpPurpose(null);
          setOtpRejected(false);
        }}
        onSubmit={(purpose, code) => act.mutate({ action: purpose, code })}
        isBusy={act.isPending}
        invalid={otpRejected}
      />

      {/* `capture="environment"` asks for the REAR camera directly rather than a gallery picker: the
          technician is photographing the work in front of them, not choosing an old picture. */}
      <input
        ref={fileInput}
        type="file"
        accept="image/*"
        capture="environment"
        className="sr-only"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) upload.mutate(file);
          // Reset so picking the SAME file twice still fires a change event — otherwise a retry after a
          // failed upload silently does nothing.
          event.target.value = "";
        }}
      />
    </main>
  );
}

function JobSkeleton() {
  return (
    <main className="flex min-h-dvh flex-col gap-4 bg-canvas p-4" aria-busy="true">
      <Skeleton className="h-6 w-52" />
      <Skeleton className="h-32 w-full rounded-card" />
      <Skeleton className="h-12 w-full rounded-md" />
      <Skeleton className="h-14 w-full rounded-md" />
    </main>
  );
}
