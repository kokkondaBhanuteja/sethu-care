# Admin Console — build status and handover

**Branch:** `feat/be-fe-restructure`
**Last updated:** 2026-07-29

This is the working state of `frontend/apps/admin`. It exists because the console was built in one
long session across several parallel workstreams; this file is what a fresh pair of eyes needs.

---

## What is done

### The console itself — sections A–F of the approved designs

39 routes, nine features, both shells, matching the two design artifacts (desktop 1440×900, mobile
390×844) and `docs/Admin-Mobile-App.md` as amended by `docs/Booking-Workflow-Decisions.md`.

Auth · Live dashboard · Needs-attention · Live map · Bookings list and detail · Assign, cancel,
re-dispatch, manual completion, refund · Provider roster, profile, suspend, applications, review ·
Alerts feed and detail · Audit log · Settings (More, notifications, security, profile, help,
payouts, the desktop-only notices).

Section G is built: Customers (§6.23/6.24) and Analytics (§6.28) run on REAL endpoints
(`internal/customerops`, `internal/ops/analytics.go`); Refunds always did, being a booking action.
**Support tickets is the one section still behind the placeholder**, and not for want of UI — there
is no ticket table, domain service or intake flow anywhere in the system, so `/ops/tickets*` answers
501. `layouts/navigation.gating` keeps it gated off the mock branch; building the subsystem (and
deciding who files a ticket in the first place) is a product decision, not an endpoint to write.

Architecture, conventions and the reasoning behind them: `frontend/apps/admin/CLAUDE.md`, and a
`CLAUDE.md` in every folder under `src/`.

### Gates

Green as of 2026-07-29: `turbo build` · `turbo typecheck` · `eslint` · `prettier --check` ·
`i18n:check` · `turbo test` (663 admin + 87 ui-web) · Playwright · `make -C backend check`. Zero
`any`, zero `@ts-ignore`.

**Note for whoever runs these next:** `pnpm lint` is a ROOT `eslint .`, not a turbo task — no package
defines a `lint` script, so `turbo lint` executes nothing and reports success. CI (`ci/frontend.yml`)
runs typecheck, lint and format:check only: it does not build, does not run tests and does not run
`i18n:check`.

### Performance

First paint went from ~600 KB to **146 KB gzip** (130 KB JS + 16 KB CSS):

- `@sethu/i18n` was bundling all three locales, shipping ~174 KB of Hindi and Telugu to every user
  who reads neither. English stays static (it is the fallback and must exist before first paint);
  `hi`/`te` are now separate ~23 KB chunks loaded on selection. **This also benefits the customer
  and provider apps.**
- Vendor chunks split by lifetime — forms (99 KB) and query (36 KB) are off the login path.
- `Sidebar` and `AppRoutes` no longer eagerly import the settings feature.

### Observability

`src/lib/observability/` — an error reporter and an analytics client behind transport seams. A
vendor is installed once at boot; no call site changes. The reporter **scrubs before transmitting**
(PII, tokens, payment references, long free text).

### Tests

Vitest + Testing Library + jsdom + Playwright, wired into `turbo` so CI runs them.
`pnpm --filter admin test`. Covered so far: `lib/format` (spec §4.7's table), `lib/permissions` (the
§10.3 risk register, including "no irreversible action may offer undo"), `hooks/useStepUp` (both
halves of the 60-second window).

### Bugs found by driving the real app — all fixed

1. The 2FA code input swallowed every second digit (stale-closure focus bounce).
2. A page refresh locked the operator out of every permission-gated route — `@sethu/core`'s
   `hydrate()` restored the token but not the user, so `can()` saw a null identity.
3. `overflow-wrap: anywhere` broke words mid-syllable in tables.
4. CSS grid blowout crushed the dashboard's activity rail at 1280px.
5. `formatAge` rendered `34m 15s` where the design shows `34m`.

---

## Next scope item — support tickets

The screens are built (desktop BOX 68–84, mobile BOX 110–134) and gated. What is missing is
everything behind them: a `tickets` + `ticket_messages` schema, sqlc queries, a domain service, the
three handlers — and, first, the product decision of **who files a ticket**. Nothing in the customer
or provider app creates one today, so the subsystem would launch permanently empty until a
customer-facing "contact support" flow exists.

`Services`, `Pricing`, `Reports` and `Platform settings` are stubs for a different reason: the
spec's route table names them and **no artifact draws them**. They cannot be built without inventing
UI. They need design before they need engineering.

## Sections drawn but deliberately not built

Customer **notes**, **goodwill credit**, **saved payment instruments**, **wallet balance** and
**email** are in the artifact and are NOT rendered. None has a store or an endpoint: the contract's
only customer mutation is `block`. They were shipped once against mock data and removed, because a
Grant-credit button that reports success against an in-memory store is worse than an absent one.
Adding any of them starts with a migration, not a component.

---

## Pagination — read before "adding" it

There is deliberately **no numbered pager anywhere**, on either surface. The artifacts paginate with
a count line plus Load more — "Showing 10 of 24 active bookings", "Showing 10 of 84 · Kompally has 2
of the 5 providers this zone needs". `components/ui/Pagination.tsx` implements exactly that, and its
doc comment records the reasoning: these are queues an operator scans top-down looking for the worst
problem, where "page 3" has no meaning.

Currently wired on: bookings list (desktop + mobile) and audit log (desktop + mobile) — the two
genuinely unbounded datasets. The provider roster and applications queue render their count line but
have no Load more, because their mock fixtures fit on one page; they need it when the real endpoints
return more than the page size. The needs-attention feed intentionally has none — it is an exception
queue that should never be long enough to page.

If a numbered pager is ever wanted, it is a design change, not a missing feature.

---

## Not done — the remaining work, in priority order

1. **Support tickets** — see above.
2. **Full verification sweep.** Needs: every route at 390/768/1024/1400 against a LIVE backend (the
   Playwright suite runs mocks-only, so it cannot catch a broken real-API mapping), the
   `VITE_MOCK_MODE=error|empty` sweep, keyboard-only passes, both multi-step destructive flows.
3. **List virtualisation** — spec §2.4 requires it above ~30 rows. The audit log will render 500
   DOM rows if an operator keeps loading more. The list components are shaped to be wrapped.
4. **Offline cache** — spec §5.6 wants TanStack Query persistence in IndexedDB with a 12h TTL,
   destroyed on logout. Only the alerts acknowledgement queue is genuinely durable today.
5. **Session expiry and token refresh** — not wired.
6. **Screenshot blocking** — `FLAG_SECURE` on Android, iOS privacy blur (spec §5.6). Needs a
   Capacitor plugin.
7. **Biometric step-up** — `hooks/useStepUp` and `components/ui/StepUpChallenge` are complete but
   collect a passcode; the Capacitor biometric plugin is not installed. Integration point is
   commented in `StepUpChallenge.tsx`.
8. **Real `hi`/`te` translations** — keys are complete in all three locales but the values are
   English placeholders. `pnpm i18n:sync-admin` keeps the key sets aligned.
9. **`pnpm cap:sync`** — the native projects still hold an older web build.
10. **Scaffolding to remove before production**: `src/mocks/counterStore.ts` (a dev crutch so the
    badges move) and the `?shell=mobile` dev override in `hooks/useBreakpoint.ts`.
11. **`VITE_USE_MOCKS` defaults to `true`** (`src/lib/env.ts`). A production build that forgets the
    variable ships the whole console on mocks while `APP_BUILD.label` still reads "Production". A
    naive build-time guard would break the Playwright suite, which builds production bundles with
    mocks on deliberately — so this needs a deploy-time check, not a bundler one.
12. **No deployment path**: no container build for the Go API, no deploy job in either CI workflow,
    and **no SPA fallback config anywhere** — with 38 React Router routes, a direct load of
    `/bookings/:id` 404s on any static host without a rewrite rule.

---

## Known deviations from the approved designs

Both deliberate, both need a designer's sign-off:

1. **The sidebar's "Appearance" row is omitted.** It links to `#` in the artifact and has no route,
   no screen and no theme system behind it. A nav item that goes nowhere is worse than an absent one.
2. **Manual-completion attestation checkboxes default unchecked.** The artifact draws them
   pre-ticked; spec §6.14 draws them empty. In the product's most serious flow, a pre-ticked
   attestation the operator never made is an integrity problem.

Each feature's `CLAUDE.md` lists its own smaller deviations and the mock trigger (a booking id, an
email, a query param) that reaches every designed state.

---

## Recorded standards exceptions

`frontend/ENGINEERING-STANDARDS.md` Part 15 carries three, all argued there: the component CSS
layer, px token values, and the untranslated `hi`/`te` values.

Five files exceed the size caps — `routes/AppRoutes.tsx` (197) and `routes.constants.ts` (207) are
declarative tables where splitting would hurt readability, and three primitives are 3–8 lines over.

---

## The one architectural landmine

**`backend/api/openapi.yaml` is generated, not authored.** `make openapi` produces it from the huma
handlers, and `ci/backend.yml` fails on drift. Never hand-edit it. An earlier attempt did, which
broke the guard and would have been erased by the next generation; it was reverted, and the
endpoints are being declared in Go instead.
