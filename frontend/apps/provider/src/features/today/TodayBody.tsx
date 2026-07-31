import { Clock, MapPin } from "lucide-react";
import type { BookingState } from "@sethu/domain";
import { useTranslation } from "@sethu/i18n";
import { StatusPill, type StatusPillProps, cn } from "@sethu/ui-web";

import type { TodayJob } from "./today.types";

export interface TodayBodyProps {
  activeJobs: TodayJob[];
  completedJobs: TodayJob[];
  /** Opens the job screen at `PROVIDER_ROUTES.job(bookingId)`. This feature does not own navigation
   *  (no react-router import here — see this folder's own CLAUDE.md), so `pages/TodayPage.tsx` is
   *  what actually calls `useNavigate()` and supplies this. */
  onOpenJob: (bookingId: string) => void;
}

// Which i18n key names each state, keyed by the typed BookingState rather than the raw wire
// string — a Record over the full union makes an unhandled state a compile error, the same
// exhaustiveness @sethu/domain's own bookingHistoryGroup relies on.
const JOB_STATE_LABEL_KEYS: Record<BookingState, string> = {
  DRAFT: "today.state.draft",
  CONFIRMED: "today.state.confirmed",
  SEARCHING: "today.state.searching",
  ASSIGNED: "today.state.assigned",
  EN_ROUTE: "today.state.enRoute",
  ARRIVED: "today.state.arrived",
  IN_PROGRESS: "today.state.inProgress",
  AWAITING_COMPLETION: "today.state.awaitingCompletion",
  COMPLETED: "today.state.completed",
  ESCALATED: "today.state.escalated",
  RESCHEDULED: "today.state.rescheduled",
  CANCELLED: "today.state.cancelled",
  FAILED: "today.state.failed",
};

function toneForState(state: BookingState): NonNullable<StatusPillProps["tone"]> {
  switch (state) {
    case "COMPLETED":
      return "success";
    case "ESCALATED":
    case "CANCELLED":
    case "FAILED":
      return "danger";
    case "AWAITING_COMPLETION":
    case "RESCHEDULED":
      return "warning";
    case "ASSIGNED":
    case "EN_ROUTE":
    case "ARRIVED":
    case "IN_PROGRESS":
      return "info";
    case "DRAFT":
    case "CONFIRMED":
    case "SEARCHING":
      return "neutral";
  }
}

/**
 * The today screen body — PROPS ONLY. No fetching, no stores, no router.
 *
 * Renders only the non-empty case: emptiness is the screen's QueryBoundary's business here (unlike
 * the catalog, there is no on-screen control an empty state would otherwise hide), so this component
 * only has to answer "what does a job row look like" and "which heading goes with which group".
 */
export function TodayBody({ activeJobs, completedJobs, onOpenJob }: TodayBodyProps) {
  const { t } = useTranslation("provider");

  return (
    <div className="flex flex-col gap-6 p-4 pb-6">
      {activeJobs.length > 0 ? (
        <JobSection heading={t("today.active")} jobs={activeJobs} onOpenJob={onOpenJob} />
      ) : null}
      {completedJobs.length > 0 ? (
        <JobSection
          heading={t("today.completedToday")}
          jobs={completedJobs}
          onOpenJob={onOpenJob}
        />
      ) : null}
    </div>
  );
}

function JobSection({
  heading,
  jobs,
  onOpenJob,
}: {
  heading: string;
  jobs: TodayJob[];
  onOpenJob: (bookingId: string) => void;
}) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-base font-semibold text-ink">{heading}</h2>
      <ul className="flex flex-col gap-3">
        {jobs.map((job) => (
          <li key={job.id}>
            <JobRow job={job} onOpen={() => onOpenJob(job.id)} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function JobRow({ job, onOpen }: { job: TodayJob; onOpen: () => void }) {
  const { t } = useTranslation("provider");

  return (
    <button
      type="button"
      onClick={onOpen}
      className={cn(
        "flex w-full flex-col gap-1 rounded-card border border-border bg-surface p-4 text-left",
        "focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none hover:bg-inset",
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <span className="min-w-0 flex-1 truncate text-base font-medium text-ink">
          {job.serviceName}
        </span>
        <StatusPill tone={toneForState(job.state)} size="sm">
          {t(JOB_STATE_LABEL_KEYS[job.state])}
        </StatusPill>
      </div>

      {job.customerName ? (
        <span className="line-clamp-1 text-sm text-muted">{job.customerName}</span>
      ) : null}

      {job.addressLine ? (
        <span className="flex items-center gap-1 text-sm text-muted">
          <MapPin className="size-3.5 shrink-0" aria-hidden="true" />
          <span className="line-clamp-1">{job.addressLine}</span>
        </span>
      ) : null}

      {job.scheduledLabel ? (
        <span className="flex items-center gap-1 text-sm text-muted">
          <Clock className="size-3.5 shrink-0" aria-hidden="true" />
          {job.scheduledLabel}
        </span>
      ) : null}
    </button>
  );
}
