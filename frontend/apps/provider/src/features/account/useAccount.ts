import { useQuery } from "@tanstack/react-query";

import { fetchCashPosition } from "./account.api";
import { toCashPosition } from "./account.api.map";
import { ACCOUNT_QUERY_KEYS } from "./account.constants";
import type { CashPosition } from "./account.types";

export interface AccountCashState {
  position: CashPosition;
  isLoading: boolean;
  isError: boolean;
  error: unknown;
  refetch: () => void;
}

/**
 * The technician's own cash position: what is outstanding, what has been collected, and the recent
 * clearing log — READ ONLY, see CashCard.tsx's own comment on why there is no deposit mutation here.
 *
 * `standing`/`online` are deliberately NOT part of this hook's state. features/availability/
 * useAvailability.ts already owns GET /me/profile as its own independent query (Task 10);
 * `pages/AccountPage.tsx` composes that hook alongside this one rather than this feature adding a
 * second subscription to data it does not own — see this feature's CLAUDE.md.
 *
 * `technicianName` is a plain argument, not read from the session store in here: this feature must
 * not import features/auth/session.store.ts directly (ENGINEERING-STANDARDS Part 1.3 — no
 * sibling-feature imports), so `pages/AccountPage.tsx` reads the session and passes the name down,
 * the same shape `AvailabilitySwitch`'s `isPushBlocked` prop already uses for a value that comes
 * from a different feature.
 */
export function useAccount(technicianName: string | null): AccountCashState {
  const cash = useQuery({
    queryKey: ACCOUNT_QUERY_KEYS.cash,
    queryFn: () => fetchCashPosition(technicianName),
  });

  return {
    // toCashPosition({}) produces a fully zeroed, correctly-formatted CashPosition — reusing the
    // mapper for the "not loaded yet" default keeps this in lockstep with the real shape instead of
    // hand-maintaining a second all-zero constant that could drift from it.
    position: cash.data ?? toCashPosition({}, technicianName),
    isLoading: cash.isPending,
    isError: cash.isError,
    error: cash.error,
    refetch: () => void cash.refetch(),
  };
}
