import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";

import { fetchToday } from "./today.api";
import { splitJobs } from "./today.api.map";
import { TODAY_QUERY_KEYS } from "./today.constants";
import type { TodayJob } from "./today.types";

export interface TodayState {
  activeJobs: TodayJob[];
  completedJobs: TodayJob[];
  /** From GET /me/profile — which of the two empty states to show. Meaningless (and unused) once
   *  either list is non-empty. */
  isOnline: boolean;
  isLoading: boolean;
  isError: boolean;
  error: unknown;
  refetch: () => void;
}

/** The technician's first screen after signing in: what is live right now, and what got done today. */
export function useToday(): TodayState {
  const today = useQuery({
    queryKey: TODAY_QUERY_KEYS.jobs,
    queryFn: fetchToday,
  });

  const { active, completed } = useMemo(
    () => splitJobs(today.data?.jobs ?? []),
    [today.data?.jobs],
  );

  return {
    activeJobs: active,
    completedJobs: completed,
    isOnline: today.data?.isOnline ?? false,
    isLoading: today.isPending,
    isError: today.isError,
    error: today.error,
    refetch: () => void today.refetch(),
  };
}
