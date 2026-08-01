# apps/admin/src/features/customers

Scope: Customer Lookup (`/customers`, spec §6.23) and Customer Profile (`/customers/:id`, §6.24),
reached from the mobile More menu and the desktop rail's Manage group.

Purpose: Give a support conversation its context in seconds — find the customer while they are on
the phone (lookup), then answer "who is this and how should this go?" (profile), and act: call,
note, goodwill credit, block, and — the quiet subscription (§ below) — grant or revoke a plan.

## The rules this folder protects

- **Privacy is type-level.** The list carries a MASKED phone only (`CustomerSummary.maskedPhone`);
  the full number lives on `CustomerProfile.phone` and the header reveals it on a deliberate tap
  (§6.23/§6.24). Payment instruments are never more than a masked reference — no shape here could
  hold a card number.
- **Policy is read, never restated.** Block (`blockCustomer`) is high-risk with step-up + reason;
  `useCustomerProfile` reads that from the action registry via `useStepUp` and gates the write on a
  fresh challenge. Nothing hardcodes "requires biometric".
- **Blocking stops NEW bookings only** (§6.24): active bookings are untouched, the customer is
  notified by SMS, and unblocking is a desktop action — so mobile hides the Block button once
  blocked rather than offering a toggle it cannot honour.
- **Server content renders as-is.** Names, addresses and service text are data (they may arrive in
  Devanagari/Telugu), not UI chrome — only chrome is localised.
- **The quiet subscription is granted by ops, never bought in the app**
  (`docs/superpowers/specs/2026-08-01-quiet-subscription-design.md`) — this profile is the ONLY
  place in the console it appears; there is no top-level Subscriptions page and no plan CRUD here
  (the catalogue is a fixed, curated set — `db/seed.sql`'s three tiers — read-only from this app's
  point of view). Revoke is high-risk with step-up + a REQUIRED reason (mirrors `providerops`'
  rejection-note floor, not Block's optional-below-a-threshold note); Grant is medium-risk with no
  step-up, because its compensating action is Revoke, not a timed undo.
- **`hasSubscription` and `isCurrentlyActive` are two different facts, not one.** A plan that
  lapsed by its valid-until date but was never explicitly revoked still counts as "held" — the
  server's partial unique index blocks a NEW grant until that row is revoked — so `SubscriptionCard`
  keeps offering Revoke on a lapsed row and does not show Grant again until it is used.

## Contents

- `CustomerLookup.{desktop,mobile}.tsx` + `CustomerResults.tsx` + `CustomerResultRow.tsx` —
  search-first (§6.23): a debounced query disabled below `MIN_QUERY_LENGTH`, so an empty box shows
  recent lookups (`recentLookups.ts`, persisted locally) rather than the whole book. States: idle /
  searching / results / no-results.
- `CustomerProfile.{desktop,mobile}.tsx` + `CustomerProfileContent.tsx` — the §6.24 record over one
  `useCustomerProfile` hook: header + actions, then a two-thirds column (stats, bookings) beside an
  aside (subscription, addresses). Content owns the dialog state and mounts the two step-up
  challenges (block, subscription revoke).
- `CustomerHeader.tsx` (identity + phone reveal + status + flags), `CustomerActionBar.tsx`
  (call/message/block — Grant/Revoke live on `SubscriptionCard` instead, since they act on a
  specific plan rather than the customer as a whole), `CustomerFlags.tsx` (loud-three on the list,
  all on the profile), `SubscriptionCard.tsx` (the quiet subscription's card: plan, discount,
  valid-until, note; "Grant plan" when none, "Revoke plan" when one is held), the section cards,
  and the dialogs (`BlockCustomerDialog`, `GrantSubscriptionDialog`, `RevokeSubscriptionDialog` —
  the last with the destructive-action warning banner and a required note).
- `useCustomerLookup.ts`, `useCustomerProfile.ts` (query + the block/grant/revoke mutations; block
  and revoke return `false` when their step-up is cancelled so the form stays open). The CAS
  `version` a mutation sends comes from the LOADED profile (customer status for block, subscription
  card for revoke), not from the dialog: it is the record as this operator actually read it, which
  is exactly what the server's compare-and-swap is asking about.
- `customers.{types,constants,fixtures,mock,api,api.map}.ts` — the data boundary.
  `subscription-plans.fixtures.ts` is the mock plan catalogue (mirrors `db/seed.sql`'s three
  tiers), kept out of `customers.fixtures.ts` because it is catalogue data shared by every
  customer, not per-profile data. The mock holds a mutable in-memory store so a block/grant/revoke
  survives the invalidation refetch, and it advances the version exactly as the server does — a
  second grant while one is already active throws the same "revoke it first" message the real
  409 carries.

## Backend

`/ops/customers`, `/ops/customers/{id}` and `/ops/customers/{id}/block` are **REAL**
(`backend/internal/customerops`). With mocks off every read is sdk call → pure mapper
(`customers.api.map.ts`) → feature types, and the block sends an `Idempotency-Key` plus the standing
CAS `version` the operator read; a stale version is the 409 the console renders as "someone else
just changed this". The mock branch is untouched.

The quiet subscription's three operations are also **REAL** (`backend/internal/subscription`,
grant/revoke wired through `internal/httpapi/admin_subscription.go`):
`GET /ops/subscription-plans` (the catalogue the grant dialog picks from — no plan CRUD, only this
one read), `POST /ops/customers/{id}/subscription/grant`, `POST /ops/customers/{id}/subscription/revoke`.
`customerDetail.subscription` rides the existing `GET /ops/customers/{id}` response — there is no
separate subscription-fetch endpoint. Same `Idempotency-Key` + CAS `version` convention as block;
`opsGrantSubscription`'s translated 409 ("this customer already has an active plan — revoke it
first") is the failure mode the design calls out by name, and the console's mutation-cache toast
surfaces it verbatim rather than a generic "something went wrong".

**What the endpoints do NOT carry, and what this feature therefore does not draw**: a wallet or
credit balance, internal notes, saved payment instruments, an email address, and linked tickets. None
of the five has a store behind it. The types cannot hold them, the aside renders Subscription and
Addresses only, and the action bar offers Call / Message / Block — Add note and Grant credit are gone
rather than mocked, because a button that reports a success the system never performed is worse than
an absent one.

Call and Message are one-tap masked contact — the telephony/Capacitor bridge is the remaining native
piece; today they confirm the intent.

Reaching states in dev: `VITE_MOCK_MODE=error|empty|slow`; a query that matches nothing is the
no-results state.

## Dependencies

`@sethu/ui-web` (Card anatomy, IconChip, StatusPill via `components/ui/Pill`), `components/ui/*`
(Modal, form controls, Button, Avatar, SearchInput), `components/states/QueryBoundary`,
`hooks/{useDebouncedValue,useStepUp}`, `lib/{format,permissions,toast}`, `layouts/*`,
`routes/routes.constants`, `@sethu/{core,i18n}` (namespace `adminCustomers`), lucide-react.

## Boundaries

No sibling-feature imports; the profile links out to bookings and tickets through `ROUTES` only.
Money/percentages/dates go through `lib/format`. No BEM class from `styles/components.css`, no
arbitrary Tailwind values. Components never import a `*.mock.ts` — only `customers.api.ts` does.

## Impacted modules

`pages/{CustomerLookupPage,CustomerProfilePage}.tsx`; the Customers item in
`layouts/navigation.constants.ts` and the More-menu row in `features/settings/settings.constants.ts`
— both now lead somewhere real, so neither is gated by `layouts/navigation.gating` any more.
