import { listMyJobs, myProfile } from "@sethu/api-client";

import { toTodayJob } from "./today.api.map";
import type { TodayJob } from "./today.types";

// THE ONLY DATA BOUNDARY for this feature. Screens and hooks call this; nothing else imports the
// generated SDK.

export interface TodayData {
  jobs: TodayJob[];
  /** From GET /me/profile. Read-only here — the availability SWITCH is a later task; this screen
   *  only needs to know which empty-state copy to show. */
  isOnline: boolean;
}

/**
 * Today's jobs, plus enough of the technician's own profile to tell the two empty states apart.
 *
 * Fired in parallel: neither read depends on the other, and serialising them would double the wait
 * on the first screen a technician sees after signing in.
 *
 * Both reads are fetched TOGETHER on purpose, even though only the empty case needs `isOnline` — a
 * technician with active jobs never sees the empty state, so a `myProfile` failure on an otherwise
 * healthy `/me/jobs` still fails the whole screen. That is a real trade-off (see the feature's
 * CLAUDE.md), accepted for now rather than building partial-degradation logic for a profile read
 * that should be at least as reliable as the jobs read it is paired with.
 */
export async function fetchToday(): Promise<TodayData> {
  const [jobsResponse, profileResponse] = await Promise.all([
    listMyJobs({ throwOnError: true }),
    myProfile({ throwOnError: true }),
  ]);

  const jobs = (jobsResponse.data?.jobs ?? [])
    .map(toTodayJob)
    .filter((job): job is TodayJob => job !== null);

  return { jobs, isOnline: profileResponse.data?.online ?? false };
}
