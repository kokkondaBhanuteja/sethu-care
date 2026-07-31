import { listMyJobs } from "@sethu/api-client";

import { toTodayJob } from "./today.api.map";
import type { TodayJob } from "./today.types";

// THE ONLY DATA BOUNDARY for this feature. Screens and hooks call this; nothing else imports the
// generated SDK.
//
// GET /me/profile is NOT read here. It used to be, fetched together with /me/jobs via
// Promise.all — but that meant a myProfile failure blanked this whole screen even when jobs loaded
// fine, and once features/availability/ existed to own the technician's online/offline state, it
// was also the only feature here that ever needed `isOnline` for anything but the empty state.
// features/availability/useAvailability.ts now owns that read, entirely independently: a
// technician who can see their jobs must see them even when the profile read fails. See
// features/availability/CLAUDE.md.

/** Today's jobs. Rows this app cannot identify or whose state it cannot parse are dropped by
 *  toTodayJob — see that function's own comment. */
export async function fetchTodayJobs(): Promise<TodayJob[]> {
  const response = await listMyJobs({ throwOnError: true });
  return (response.data?.jobs ?? []).map(toTodayJob).filter((job): job is TodayJob => job !== null);
}
