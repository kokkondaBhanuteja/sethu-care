import type { JobResponse } from "@sethu/api-client";
import { parseBookingState } from "@sethu/domain";

import type { SplitJobs, TodayJob } from "./today.types";

// PURE mappers: wire shapes in, screen shapes out, no I/O. Kept separate from today.api.ts so the
// narrowing rules can be read — and tested — without a transport.
//
// A REAL DISCREPANCY, resolved against the generated contract rather than assumed: the field that
// identifies a job on the wire is `booking_id`, not `id` — see JobResponse in
// packages/api-client/src/generated/types.gen.ts. The screens' own TodayJob still calls it `id`,
// because that is what every screen and route (`PROVIDER_ROUTES.job(id)`) wants to read.

/** Formats an ISO instant as a short local time (e.g. "9:30 AM"). Locale left `undefined` so a
 *  Telugu or Hindi reader does not get an English AM/PM baked in by a fixed locale. */
const scheduledTimeFormatter = new Intl.DateTimeFormat(undefined, {
  hour: "numeric",
  minute: "2-digit",
});

function formatScheduledLabel(value: string | undefined): string {
  if (!value) return "";
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? "" : scheduledTimeFormatter.format(parsed);
}

/** Joins the address parts the job list carries into one line, dropping any that are absent. */
function toAddressLine(raw: JobResponse): string {
  return [raw.line1, raw.city, raw.pincode]
    .filter((part): part is string => Boolean(part))
    .join(", ");
}

/**
 * One job row, or null when the row cannot be identified or its state cannot be read.
 *
 * A job with no id is a job the technician cannot open — Task 13 links every row via
 * `PROVIDER_ROUTES.job(id)`, so a missing id would be a card that leads nowhere. A job whose state
 * cannot be parsed (huma's FieldsOptionalByDefault means it may be absent or, in principle, some
 * value the client vocabulary does not know) is dropped for the same reason `parseBookingState`
 * exists at all: rendering it as if it were fine would be a guess.
 */
export function toTodayJob(raw: JobResponse): TodayJob | null {
  if (!raw.booking_id) return null;
  const state = parseBookingState(raw.state);
  if (!state) return null;

  return {
    id: raw.booking_id,
    state,
    serviceName: raw.service_name ?? "",
    addressLine: toAddressLine(raw),
    customerName: raw.customer_name ?? "",
    scheduledLabel: formatScheduledLabel(raw.scheduled_for),
    isCompleted: state === "COMPLETED",
  };
}

/**
 * Split into active and completed-today, preserving order within each group.
 *
 * Active sits first because a technician glancing at the screen mid-shift needs to see what is
 * live before anything already finished — the server already sorts `/me/jobs` this way, but this
 * function is what the screen actually renders from, so the guarantee lives here too.
 */
export function splitJobs(jobs: TodayJob[]): SplitJobs {
  return {
    active: jobs.filter((job) => !job.isCompleted),
    completed: jobs.filter((job) => job.isCompleted),
  };
}
