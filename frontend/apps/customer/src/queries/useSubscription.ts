import { useQuery } from "@tanstack/react-query";

import { fetchMembership } from "./subscription.api";
import type { Membership } from "./subscription.types";

export const SUBSCRIPTION_QUERY_KEYS = {
  membership: ["subscription", "membership"] as const,
};

// A plan changes only when ops grants or revokes one from the console — never from anything this
// customer does in the app — so refetching aggressively buys nothing. Five minutes is long enough to
// avoid needless traffic and short enough that a same-session grant (a support call while the
// customer is still on this screen) shows up without them having to force a reload.
const STALE_TIME_MS = 5 * 60 * 1000;

/**
 * The customer's own membership, or null.
 *
 * `null` covers THREE cases on purpose, and nothing here or downstream may tell them apart: no
 * subscription was ever granted, one lapsed by IST date, and the read is still loading or failed
 * outright. See docs/superpowers/specs/2026-08-01-quiet-subscription-design.md — "a lapsed member is
 * not an error state" — and note that a failed read must not make the Account screen or checkout
 * LOOK broken; it must look exactly like a customer who was never a member at all. That is also why
 * this hook exposes no `isLoading`/`isError` of its own: a caller that could react to those
 * differently is a caller that could accidentally start advertising the feature to someone it does
 * not apply to.
 *
 * @param enabled - Pass `false` while there is no signed-in session (the Account tab is reachable
 * anonymously — see `features/account/CLAUDE.md`). `/me/subscription` requires a bearer token, so
 * firing it anyway would just be a guaranteed, wasted 401; disabled, the query never runs and
 * `.data` stays undefined, which this collapses to `null` exactly like every other "nothing to
 * show" case.
 */
export function useSubscription(enabled = true): Membership | null {
  const query = useQuery({
    queryKey: SUBSCRIPTION_QUERY_KEYS.membership,
    queryFn: fetchMembership,
    staleTime: STALE_TIME_MS,
    enabled,
  });
  return query.data ?? null;
}
