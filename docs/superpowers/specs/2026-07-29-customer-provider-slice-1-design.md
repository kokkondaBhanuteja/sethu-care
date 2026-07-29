# Customer + Provider apps — Slice 1: one booking, end to end

**Date:** 2026-07-29
**Status:** design approved, implementation plan pending
**Scope:** the first of several slices. Later slices thicken each app.

---

## Why this slice

`apps/customer` and `apps/provider` are empty scaffolds — three files each (`App.tsx`,
`main.tsx`, `index.css`) rendering placeholder tabs. Meanwhile the backend already serves
**22 customer/provider operations** through the generated client, and both workflow docs
mark nearly every step `[live]`. This is a UI build, not a full-stack one.

Neither app alone produces a working business, which is what shaped the slice:

- **Customer app alone** — a customer books, dispatch assigns, and the job dies at `ASSIGNED`.
  The provider drives every subsequent transition (`DEPART` → `ARRIVE` → `VERIFY_START` →
  `REQUEST_COMPLETION` → `VERIFY_COMPLETION`), so nothing can complete.
- **Provider app alone** — no bookings exist to work.

So slice 1 is a **thin vertical slice through both apps**: one booking, from tap to
`COMPLETED`, including the dual-OTP handshake. Everything else is thickening around that spine.

## Decisions taken

| Decision | Choice | Rationale |
|---|---|---|
| Decomposition | Vertical slice through both apps | Neither app alone completes a booking |
| Design source | Derived from workflow docs, reviewed in Storybook | No screen spec exists; admin's came from a 2,858-line doc that has no equivalent here |
| Imagery | **Photographic / realistic**; Clay Studio superseded | `docs/DESIGN-SYSTEM -FOR PROMPTS.MD` no longer governs these two apps |
| Mobile primitives | Extend `@sethu/ui-web` | `Button`/`Card`/`Input`/`EmptyState`/`Skeleton`/`StatusPill` already exist and are token-driven; a second package forks all six on day one. All three apps are web apps — Capacitor only wraps them |
| Surfaces | Mobile-first (390px), fluid to ~768px | Provider is a one-handed field tool; customer desktop is its own later slice |
| Sequencing | Screen-first, promote on second use | Matches `frontend/CLAUDE.md`'s existing rule; avoids designing primitives before screens teach us their shape |
| Job codes | Start code fixed per customer, shown in-app; Completion code fresh per booking by SMS | Rapido-style familiarity at the door; the half that guards payment stays fresh. See "The OTP model" below for the residual trade-off |
| Testing | Full e2e with a seeded database | These apps have no mock branch, so e2e needs a live API |

## Scope

**In.** Customer: splash/boot, phone→OTP, home/catalog, service detail, address, confirm &
Book Now, live booking (the spine). Provider: splash/boot + location permission, phone→OTP,
today/job list + online toggle, job detail (the spine) including before/after photos.

**Out.** Offers, profile, booking history, cash deposit, earnings, review submission, desktop
layouts, full offline queueing, Playwright coverage beyond the two happy paths.

## Architecture

Both apps take the structure the admin console proved, minus the two-shell split:

```
apps/<app>/src/
  routes/          route table + auth guard
  layouts/         MobileShell — app bar + tab bar + scroll region; safe areas handled once
  features/<name>/ <Screen>.tsx · use<Screen>.ts · <name>.{api,api.map,types,constants}.ts
  components/      app-shared only (2+ features)
  lib/             env · http/apiError · query/queryClient
```

### No mock branch

Neither app gets `VITE_USE_MOCKS`. Storybook stories are fed fixtures as props; the running
app always talks to the real API.

This is a deliberate departure from admin. The backend is already live for these operations,
so the dual-branch mock transport buys nothing — and it is exactly the mechanism that let a
forgotten env var ship a console serving invented data under a "Production" label. The cost
is losing the `VITE_MOCK_MODE=error|empty|slow` sweep; the four data states are exercised in
Storybook instead, where all four can be seen side by side rather than by reloading with a
different environment.

## Screens

**Customer**

| # | Screen | Operations |
|---|---|---|
| 1 | Splash / boot | session hydrate |
| 2 | Phone → OTP | `requestOtp`, `verifyOtp` |
| 3 | Home / catalog | `listCategories`, `listServices` |
| 4 | Service detail | `getService` — variant + `From ₹`, price computed server-side |
| 5 | Address | `listAddresses`, `createAddress` |
| 6 | Confirm & Book Now | `createBooking` + `Idempotency-Key` |
| 7 | **Live booking** (spine) | `getBooking` polled — 60s countdown → `SEARCHING` → `ASSIGNED` → `EN_ROUTE` → `ARRIVED` → `IN_PROGRESS` → `AWAITING_COMPLETION` → `COMPLETED` |

**Provider**

| # | Screen | Operations |
|---|---|---|
| 1 | Splash / boot | session hydrate + location permission |
| 2 | Phone → OTP | same primitives as customer |
| 3 | Today | `listMyJobs`, `setAvailability`, `updateLocation` |
| 4 | **Job** (spine) | `transitionBooking` ×5, `signPhotoUpload` → upload → `recordPhoto` |

## Shared primitives

Building both apps in one slice makes the second use honest rather than speculative.
Promoted to `@sethu/ui-web` with the full triplet (component + story + test):

| Primitive | Consumers |
|---|---|
| `OtpInput` | customer login · provider login · provider Start code · provider Completion code — 4 |
| `AppBar` / `TabBar` | both shells — 2 |
| `Sheet` (bottom) | address picker · variant picker · payment method — 3 |
| `StatusRail` | customer tracking · provider job progress — 2 |
| `PriceRow` | service detail · confirm · job card — 3 |

App-local until a second use appears: `ServiceCard`, `JobCard`, `PhotoTile`, `CountdownRing`.

### Two extractions outside `ui-web`

- **`@sethu/domain` gains the booking state machine** — the thirteen states
  (`internal/booking/state.go`), legal transitions and live/terminal groupings. Both spine
  screens live on it, admin re-declares it in two places today, and the root rule already says
  vocabularies come from `@sethu/domain`.

  Note one wrinkle to record rather than paper over: `RESCHEDULED` exists in the Go state
  machine but is **unreachable under D1** ("no rescheduling exists"). The extraction should
  carry it with that fact attached, so a future reader does not build UI for a state the
  product forbids.
- **`lib/format` becomes shared** — en-IN money, date, relative time, phone masking. Currently
  admin-local; all three apps need it identically, and money formatting duplicated three ways
  is how ₹ totals start disagreeing.

## Data flow

Session through `@sethu/core`. Server state in TanStack Query only. Generated client throughout.

**Polling by state.** No websocket layer exists (the outbox is server-side), and a flat
interval is wrong in both directions:

| State | Interval | Why |
|---|---|---|
| `SEARCHING` | ~3s | the customer is staring at a spinner |
| `ASSIGNED`, `EN_ROUTE` | ~10s | ETA and position move |
| `ARRIVED`, `IN_PROGRESS`, `AWAITING_COMPLETION` | ~15s | waiting on a human, not a system |
| terminal | stop | nothing left to learn |

Plus refetch on focus and on Capacitor `appStateChange` — a backgrounded phone should not
poll at all, and should catch up instantly on resume.

**The 60-second window is server-timed.** The countdown renders from the API's
`cancellable_until`, never a client clock (workflow §8.5) — a skewed device would otherwise
offer a cancel the server rejects. At zero the affordance is **removed**, not disabled.

**Mutations never retry.** These create bookings and complete jobs. `Idempotency-Key` per
submit attempt on `createBooking` and every `transitionBooking`.

**Photos** are three steps (`signPhotoUpload` → direct Cloudinary upload → `recordPhoto`)
where the slow middle step is not our API. It needs its own progress and failure handling.

## The OTP model — a deliberate deviation

**Decision:** the customer's **Start code is fixed per customer** and displayed in-app
(Rapido-style); the **Completion code stays fresh per booking** and is delivered by SMS.

**Implementation, without a migration.** Keep minting a `START` challenge per booking exactly
as now — same `booking_id` binding, same 5-attempt cap, same window opening at `ARRIVED` —
but derive the *digits* from a stable per-customer secret instead of fresh randomness. Only
code generation in `internal/verification` changes. `otp_challenges.purpose` is untouched, so
a Start code still cannot be replayed as a Completion code, which is the attack
`00007_verification.sql` was written to prevent.

**Residual trade-off, on the record.** A technician who served a customer before knows their
Start digits, so during a later booking's arrival window they could mark themselves arrived
without being there. The cost is inflated arrival/SLA metrics and an early job clock — not
payment, which still requires the fresh Completion code. The digits also become a long-lived
secret visible to anyone who sees the customer's screen. Accepted deliberately in exchange
for the convenience of never waiting on an SMS at the door.

## Errors and offline

Beyond the four data states, four failures get designed screens rather than a toast:

- `FAILED` → apology + goodwill credit (auto-issued server-side; the booking never appears in
  history, per D4)
- `ESCALATED` → *"We're personally arranging your technician"* — the admin rescue stays invisible
- OTP wrong / expired / attempts-exhausted → three distinct messages; the backend already
  distinguishes them
- Booking refused because the customer is blocked (`customer_admin_states`) → a real message

**Offline: detect and block, do not queue.** A `VERIFY_START` that silently fires twenty
minutes later — after the technician gave up and left — is worse than an honest failure.
Photos are the exception and may queue, being evidence rather than state transitions.

## Testing

Both apps have **zero test infrastructure** today: no `vitest.config.ts`, no test files. This
slice adds Vitest + Testing Library + jsdom per app, mirroring admin's setup.

- **Storybook** — a story per screen covering all four data states. This is the design review
  artifact, not a catalog.
- **Unit** — mappers, the countdown's server-time derivation, the polling interval selector,
  and the state machine's legal-transition guard.
- **E2E with a seeded database** — a seed harness (customers, services, an online technician,
  an assignable booking) plus one Playwright happy path per app against the live API. Unlike
  admin's mock-only suite, these run against a real server, so the harness must reset state
  between runs.
- The **dual-OTP handshake** is the single most valuable integration test.

Storybook also needs wiring into `turbo` and CI — `build-storybook` is currently in no
pipeline, so it can break silently.

## Open questions

1. **Photographic assets are not yet available.** Components take image props with defined
   aspect ratios and blur-up placeholders, so generated files drop in without rework — but
   screens will render placeholders until the imagery exists.
2. **Cloudinary credentials** are required for the photo step to work end to end.
3. **`landing`** is untouched by this slice and still has its own single component.
