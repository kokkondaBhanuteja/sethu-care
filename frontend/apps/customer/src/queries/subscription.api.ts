import { mySubscription } from "@sethu/api-client";
import type { MySubscriptionOutputBody } from "@sethu/api-client";

import type { Membership } from "./subscription.types";

// THE ONLY DATA BOUNDARY for the customer's own subscription read.
//
// `GET /me/subscription` NEVER 404s — a customer with no active plan gets `has_subscription: false`
// (fields simply absent under huma's FieldsOptionalByDefault), a well-defined EMPTY answer per
// `internal/subscription/CLAUDE.md`. `mapMembership` mirrors that: it never throws for "no
// subscription", it returns null — exactly the same value `useSubscription.ts` falls back to for a
// read that is still loading or that failed outright. All three cases must be visually
// indistinguishable on every screen this renders on, which is why they share one value instead of a
// richer "why is this null" shape.

/** Narrow the wire response into `Membership | null`. Exported for its own unit test. */
export function mapMembership(body: MySubscriptionOutputBody): Membership | null {
  if (!body.has_subscription || !body.plan_name || !body.valid_until) return null;

  const validUntil = new Date(body.valid_until);
  // An unparseable date must not become a membership card claiming a date it cannot show — treat it
  // the same as "no subscription" rather than rendering "Invalid Date".
  if (Number.isNaN(validUntil.getTime())) return null;

  return {
    planName: body.plan_name,
    discountBps: body.discount_bps ?? 0,
    validUntil,
  };
}

export async function fetchMembership(): Promise<Membership | null> {
  const response = await mySubscription({ throwOnError: true });
  return response.data ? mapMembership(response.data) : null;
}
