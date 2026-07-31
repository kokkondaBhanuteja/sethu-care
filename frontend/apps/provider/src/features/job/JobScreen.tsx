import { useRef } from "react";
import { useTranslation } from "@sethu/i18n";

import { JobBody } from "./JobBody";
import { JobInvalidLink, JobSkeleton } from "./JobStates";
import { OtpSheet } from "./OtpSheet";
import { useJob, type JobScreenCredential } from "./useJob";

export type { JobScreenCredential } from "./useJob";

export interface JobScreenProps {
  credential: JobScreenCredential;
}

/**
 * The job screen: renders the four states (invalid credential, loading, error, loaded) from
 * `useJob.ts` — see that file for the query, the mutations, and `JobScreenCredential`'s own comment
 * on why the credential is an explicit prop rather than something read from `location` here.
 *
 * Renders CONTENT ONLY — no outer `<main>`/shell. `App.tsx`'s break-glass route wraps this in a bare
 * `<main>` (there is no session, so no chrome to share with another screen); `pages/JobPage.tsx`
 * wraps it in `MobileShell`+`AppBar` (a back button to Today, matching that page's siblings). See
 * `JobStates.tsx`'s own comment on why its loading/invalid states are content-only for the same
 * reason.
 */
export function JobScreen({ credential }: JobScreenProps) {
  const { t } = useTranslation("jobs");
  const fileInput = useRef<HTMLInputElement>(null);
  const state = useJob(credential);

  // ONE MESSAGE FOR EVERY AUTH FAILURE on the break-glass route, matching the backend's own choice:
  // a malformed link, an unknown, revoked, expired or reassigned one all resolve to the same
  // refusal, because telling an unauthenticated caller which check failed lets them probe for live
  // tokens. A malformed token never reaches the network at all — `hasValidCredential` catches it
  // before the query is ever enabled.
  if (!state.hasValidCredential) return <JobInvalidLink t={t} />;

  if (state.isPending) return <JobSkeleton />;

  if (state.isError || !state.job) return <JobInvalidLink t={t} />;

  return (
    <>
      <JobBody
        job={state.job}
        onAction={(action) => state.act(action)}
        onVerifyWithCode={state.openOtp}
        onPickPhoto={() => fileInput.current?.click()}
        isBusy={state.isBusy}
        photoCount={state.photoCount}
      />

      {state.error ? (
        <p role="alert" className="px-4 pb-4 text-center text-sm text-danger-fg">
          {t("photos.error")}
        </p>
      ) : null}

      <OtpSheet
        purpose={state.otpPurpose}
        onClose={state.closeOtp}
        onSubmit={(purpose, code) => state.act(purpose, code)}
        isBusy={state.isBusy}
        invalid={state.otpRejected}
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
          if (file) state.uploadPhoto(file);
          // Reset so picking the SAME file twice still fires a change event — otherwise a retry after a
          // failed upload silently does nothing.
          event.target.value = "";
        }}
      />
    </>
  );
}
