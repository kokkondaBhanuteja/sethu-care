import type { SubscriptionPlan } from "./customers.types";

// The quiet subscription's plan catalogue (docs/superpowers/specs/2026-08-01-quiet-subscription-
// design.md), mirroring the three tiers `db/seed.sql` grants ops the same names and rates from —
// escalating discount with escalating commitment length, matching a hostel owner, a PG operator
// and a multi-unit landlord in turn. Kept in its own file rather than folded into
// customers.fixtures.ts: it is catalogue data (shared by every customer), not per-profile data.

export const SUBSCRIPTION_PLAN_FIXTURES: readonly SubscriptionPlan[] = [
  { id: "plan_hostel", name: "Hostel Partner", discountBps: 1000, durationDays: 90 },
  { id: "plan_pg", name: "PG Partner", discountBps: 1500, durationDays: 180 },
  { id: "plan_landlord", name: "Landlord Partner", discountBps: 2000, durationDays: 365 },
];
