# apps/admin/src/features/customers

Scope: Customer Lookup (`/customers`, spec §6.23) and Customer Profile (`/customers/:id`, §6.24),
reached from the mobile More menu and the desktop rail's Manage group.

Purpose: Give a support conversation its context in seconds — find the customer while they are on
the phone (lookup), then answer "who is this and how should this go?" (profile), and act: call,
note, goodwill credit, block.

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

## Contents

- `CustomerLookup.{desktop,mobile}.tsx` + `CustomerResults.tsx` + `CustomerResultRow.tsx` —
  search-first (§6.23): a debounced query disabled below `MIN_QUERY_LENGTH`, so an empty box shows
  recent lookups (`recentLookups.ts`, persisted locally) rather than the whole book. States: idle /
  searching / results / no-results.
- `CustomerProfile.{desktop,mobile}.tsx` + `CustomerProfileContent.tsx` — the §6.24 record over one
  `useCustomerProfile` hook: header + actions, then a two-thirds column (stats, bookings, notes)
  beside an aside (wallet, addresses, payments, tickets). Content owns the dialog state and mounts
  the two step-up challenges.
- `CustomerHeader.tsx` (identity + phone reveal + status + flags), `CustomerActionBar.tsx`
  (call/message/note/credit/block), `CustomerFlags.tsx` (loud-three on the list, all on the
  profile), the section cards, and the three dialogs (`BlockCustomerDialog`, with the
  consequences banner).
- `useCustomerLookup.ts`, `useCustomerProfile.ts` (query + the block mutation, which returns `false`
  when the step-up is cancelled so the form stays open). The CAS `version` the block sends comes from
  the LOADED profile, not from the dialog: it is the record as this operator actually read it, which
  is exactly what the server's compare-and-swap is asking about.
- `customers.{types,constants,fixtures,mock,api,api.map}.ts` — the data boundary. The mock holds a
  mutable in-memory store so a block survives the invalidation refetch, and it advances the version
  exactly as the server does.

## Backend

`/ops/customers`, `/ops/customers/{id}` and `/ops/customers/{id}/block` are **REAL**
(`backend/internal/customerops`). With mocks off every read is sdk call → pure mapper
(`customers.api.map.ts`) → feature types, and the block sends an `Idempotency-Key` plus the standing
CAS `version` the operator read; a stale version is the 409 the console renders as "someone else
just changed this". The mock branch is untouched.

**What the endpoints do NOT carry, and what this feature therefore does not draw**: a wallet or
credit balance, internal notes, saved payment instruments, an email address, and linked tickets. None
of the five has a store behind it. The types cannot hold them, the aside renders Addresses only, and
the action bar offers Call / Message / Block — Add note and Grant credit are gone rather than mocked,
because a button that reports a success the system never performed is worse than an absent one.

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
