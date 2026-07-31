import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";

import { fetchTodayJobs } from "./today.api";
import { splitJobs } from "./today.api.map";
import { TODAY_QUERY_KEYS } from "./today.constants";
import type { TodayJob } from "./today.types";

export interface TodayState {
  activeJobs: TodayJob[];
  completedJobs: TodayJob[];
  isLoading: boolean;
  isError: boolean;
  error: unknown;
  refetch: () => void;
}

/**
 * The technician's first screen after signing in: what is live right now, and what got done today.
 *
 * `isOnline` is DELIBERATELY NOT part of this state any more — it comes from GET /me/profile, which
 * features/availability/useAvailability.ts now owns as its own independent query. `pages/TodayPage.tsx`
 * reads that hook directly for the empty state's copy; see today/CLAUDE.md and
 * features/availability/CLAUDE.md for why the two reads were split.
 */
export function useToday(): TodayState {
  const today = useQuery({
    queryKey: TODAY_QUERY_KEYS.jobs,
    queryFn: fetchTodayJobs,
  });

  const { active, completed } = useMemo(() => splitJobs(today.data ?? []), [today.data]);

  return {
    activeJobs: active,
    completedJobs: completed,
    isLoading: today.isPending,
    isError: today.isError,
    error: today.error,
    refetch: () => void today.refetch(),
  };
}
