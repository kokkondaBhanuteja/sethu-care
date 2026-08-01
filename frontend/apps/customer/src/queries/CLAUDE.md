# apps/customer/src/queries

Scope: App-shared TanStack Query read hooks — cross-feature only. Feature-specific reads stay inside
their own feature folder.

Purpose: Data more than one feature needs, which therefore belongs to neither (Part 3.2's
promote-upward rule). Today that is exactly one thing: the customer's own subscription
(`GET /me/subscription`), read by both `features/account` (the Account screen's plan card) and
`features/booking` (the checkout screen's discounted-total preview).

## Contents

| File                        | Responsibility                                                             |
| ---------------------------- | --------------------------------------------------------------------------- |
| `subscription.types.ts`      | `Membership` — post-mapper shape, `null` for "nothing to show"             |
| `subscription.api.ts`        | The data boundary: `fetchMembership`, `mapMembership` (exported for its own unit test) |
| `subscription.api.test.ts`   | The mapper's collapse-to-null cases                                        |
| `useSubscription.ts`         | The read: `Membership \| null`, never `isLoading`/`isError` of its own      |

## The quiet subscription — read this before touching anything here

Full design: `docs/superpowers/specs/2026-08-01-quiet-subscription-design.md`. The one rule that
governs this folder: **`null` means "show nothing", and it covers three unrelated cases on
purpose** — no subscription was ever granted, one lapsed by IST date, and the read is still loading
or failed outright. `useSubscription` deliberately exposes no way to tell those apart. A caller that
could react to "loading" differently from "no subscription" is a caller that could accidentally
render a placeholder, a skeleton, or an error banner shaped like a membership card — which is
exactly the kind of trace a non-member must never see, even for one frame, even on a slow network.

`Membership.discountBps` is basis points (1000 = 10%), read here only for display formatting or for
`@sethu/domain`'s `applyDiscountBps` (`features/booking/ConfirmScreen.tsx`) — never compared,
rounded, or used to gate anything in this folder. The backend is the only place a discount is ever
authoritative; see that function's own doc comment for why the checkout screen still needs a
client-side preview at all.

## Business logic

- `mapMembership` treats `has_subscription` falsy, or any of `plan_name`/`valid_until` missing
  despite `has_subscription: true`, or an unparseable `valid_until`, as the SAME "nothing" —
  `null`. A malformed partial payload must fail closed, never render a blank plan name or a NaN
  discount.
- Five-minute `staleTime` on the query: a plan changes only via an ops grant/revoke, never from
  anything the customer does in this app, so aggressive refetching buys nothing.

## Dependencies

`@sethu/api-client` (`mySubscription`, `MySubscriptionOutputBody`), `@tanstack/react-query`.

## Boundaries

- Components never import `subscription.api.ts` directly — always `useSubscription`.
- Nothing in this folder does date/percentage FORMATTING for display — that stays in the feature
  component that renders it (`features/account/MembershipCard.tsx`), because a post-mapper `Date` is
  what a story fixture should hold, not a pre-formatted string tied to one locale.

## Impacted modules

`features/account/AccountScreen.tsx` + `MembershipCard.tsx`, `features/booking/ConfirmScreen.tsx` +
`BookingPriceSummary.tsx`.
