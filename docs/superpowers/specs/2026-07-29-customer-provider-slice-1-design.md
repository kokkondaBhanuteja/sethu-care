# Customer app + technician link — Slice 1

**Date:** 2026-07-29 (fourth pass; two review rounds, technical + product)
**Status:** design approved, implementation plan pending

---

## Revision history

**v1** claimed "the backend already serves 22 operations — this is a UI build." False. The
workflow docs mark steps `[live]`, which means *an endpoint exists*, not *the flow works*. It
also cut a vertical slice through customer **and** provider apps.

**v2** fixed the premise and re-cut to customer app + an ops concierge, where an operator phones
the customer to collect the OTP and drives the job from the admin console.

**v3** replaced the concierge. It could not survive its own SMS: the DLT-approved
template the customer holds
(`internal/notifications/notifications.go:152`) reads *"Your SETHU-CARE start code is %s.
**Share it with your technician** to begin."* An operator ringing from an unknown number to ask
for that code is the exact shape of UPI/OTP fraud in India, aimed at exactly this demographic. A
meaningful share of customers would refuse — correctly — stalling the job with a technician on
the clock. The template lives on MSG91's side under TRAI rules and cannot be reworded here.

**v4 (this)** automates job assignment, by decision. That removes ops from the happy path — and
therefore forces a technician surface into the slice, because assignment the technician never
learns about is not automation, it is a relocated phone call. It also makes the 60-second cancel
window honest again, so that returns.

Recorded deviation: `ROADMAP.md` §12 launches P1 on manual assignment and §4.4 argues for running
the business on the manual escape hatch first to learn what a good match is before automating.
This slice overrides that deliberately.

## The slice

**Customer app + automated dispatch + a tokenised technician job link.**

The customer attests in their own app; the technician drives the journey from a one-page web
link; nothing in the happy path requires an operator.

The insight that resolves it: **the OTP exists because the customer had no app.** It is a channel
for customer consent to reach the system *through* the technician. Slice 1 gives the customer an
authenticated app — the session already *is* the possession factor. A tap from that session is
stronger evidence than an operator typing digits relayed over a phone line, and the customer is
the disinterested witness.

`internal/booking/permission.go:26` currently grants `ActionVerifyStart` and
`ActionVerifyCompletion` to `RoleTechnician` only. Slice 1 adds `RoleCustomer`. The switch is
watched by the `exhaustive` linter, so the change is explicit by construction.

| Actor | Does |
|---|---|
| **Customer** (app) | book · cancel · **"My technician is here"** · **"Work is done — I'm satisfied"** · pay · review |
| **Dispatch worker** | assigns automatically from the ranked candidate list; fails honestly after a timeout |
| **Technician** (SMS link) | on my way · arrived · before/after photos · work done |
| **Ops** (admin console) | exceptions only — escalations, rescue, refunds, cash deposit-on-behalf |

OTP-over-SMS is retained as the fallback for a customer who cannot attest, and becomes the
primary mechanism again in slice 2 when the technician has a full app.

**Why a link and not an app:** it is one mobile web page — no store release, no push
infrastructure, no auth build, no Capacitor project. It restores the parts of the trust model the
concierge destroyed (the customer reads a code to the person at their door, exactly as the
DLT-approved SMS instructs) and it recovers the before/after photos that the manual-completion
evidence gate depends on.

## Backend work — in scope, sequenced

Each item ripples handler → `make openapi` → `pnpm api:generate` in one PR.

**Must land before any screen work** (the live screen is the spine and depends on them):

1. **Ownership check on `getBooking`.** The route carries `bearerSecurity()` with no role
   metadata and `booking.Get` filters by id alone, so any authenticated user can read any
   booking. This is **first**, because item 2 turns it into a PII leak.
2. **Widen `bookingResponse`** — five fields today (`internal/httpapi/bookings.go:77-83`). Add
   service name, address, technician identity (name, employee id, photo), state timestamps and
   the payment reference.
3. **`RoleCustomer` on `ActionVerifyStart` / `ActionVerifyCompletion`** (`permission.go:26`),
   plus a `version` field on `transitionRequest` — it carries none today, so every transition
   bypasses the stale-version CAS that `rescue.requireVersion` enforces everywhere else.
4. **The dispatch worker** — the reason this slice exists in this shape. `ops.Candidates` already
   ranks eligible technicians and `ops.StartSearch` shows the system-actor pattern
   (`Actor: nil, ActorRole: identity.RoleAdmin`). What is missing is the loop: on `SEARCHING`,
   take the top candidate and assign; retry on a short interval while none is eligible; after a
   timeout, `FAIL` — which already issues the goodwill credit through the existing
   `booking.failed → IssueFailureCredit` subscription. `ops.Assign` currently demands a non-nil
   `adminID`, so it needs a system variant.

   **Honest limit:** eligibility is city-scoped. `db/queries/ops.sql:22` describes it as *"same
   city as the job (a coarse stand-in for service radius until P2)"*, so there is no radius and
   nothing to widen. The customer workflow's "auto-widening rounds (~15s each)" is not backed by
   anything yet — this slice ships retry-until-timeout within a city, not widening rings, and the
   UI must not imply otherwise.
5. **`cancellable_until` + the 60-second cancel guard.** Restored from v2. Automating dispatch
   makes D2's own justification true again — `Booking-Workflow-Decisions.md` §3.3: *"by the time
   the window closes, dispatch has genuinely happened or escalated."* `CanPerform`
   (`permission.go:19`) is role-only and takes no time argument, so the guard is new work.
6. **The technician job link.** A tokenised per-job URL, SMS'd on assignment. One page: on my way
   / arrived / start-code field / before-after photo capture / work done. Needs a token issue +
   resolve endpoint scoped to one booking, and the existing `signPhotoUpload` → Cloudinary →
   `recordPhoto` flow behind it.
7. **Serviceability gate.** No `service_areas` table exists; `addresses.city` is free text and
   dispatch joins `job.city = t.city` on **exact string equality** (`db/queries/ops.sql:47`), so
   "Secunderabad" silently yields zero candidates. Check a serviceable-pincode list **before**
   the Book Now tap, and derive city from pincode rather than customer free text.
8. **Operating-hours gate.** Booking creation has no time validation. Less critical now — the
   dispatch worker's timeout means a 2am booking fails honestly with a credit within minutes
   rather than sitting until someone opens a queue at 9am, which is exactly the outcome
   `ROADMAP.md` §5.3 prefers. Still worth having, so the customer is told "we open at 8am" rather
   than being failed after trying.
9. **`GET /me`** for boot hydrate. `verifyOTP` returns `{token, role, name}` once and nothing
   re-reads it, so boot can only decode the stored JWT locally.
10. **Idempotency store.** `Idempotency-Key` is decorative without Redis, and `docker-compose.yml`
   ships Postgres only with the Redis block commented out. Either enable Redis in compose and CI,
   or back it with Postgres — `rescue.replayInto` is the precedent.
11. **Payment ordering decision.** `getPayment` reads a collection row created **only** by
   `RecordCompletion` on `booking.completed`, and `capturePayment` is admin-only. So a UPI link
   exists only *after* completion. Either state "pay after completion, ops captures", or add
   pre-completion collection.
12. **`listMyBookings` summary fields.** It returns seven fields with no technician and no
    payment status, so the history screen would be an N+1 of `getBooking` + `getPayment` per row.
13. **Admin deposit-on-behalf** for cash — see below.
14. **Technician photo + employee id.** `users` has no photo column and `technicians.rating`
    defaults to `5.00`, so a trust card would show a fabricated perfect score.

Dropped from v2: the in-app *start code* and the OTP *re-issue* endpoint. Customer attestation
removes the need for both on the happy path.

**Decided — the manual-completion gate.** `rescue.ManualComplete` requires at least one
call-attempt id (`actions.go:475`) and the server always returns an empty list because no call log
exists (`contexts.go:372`), so the designed completion escape hatch is currently closed. The gate
is **not** relaxed — it is a real safety control, and an admin closing a job on no evidence is the
outcome the whole dual-OTP design exists to prevent. Instead:

- **Photos** now exist, because the technician link captures before/after — half the gate is
  satisfied by construction.
- **Call attempts** get a "log call attempt" action in the admin booking detail, writing a real
  record. Small, honest, and it keeps the evidence requirement meaningful.

15. **Call-attempt log** — the table plus the ops action that writes to it.

## Screens

| # | Screen | Notes |
|---|---|---|
| 1 | Boot | hydrate via `GET /me`, **language picker** (en/hi/te) |
| 2 | Catalog | **browsable anonymously** — `listCategories`/`listServices` carry no `Security`; auth defers to the Book tap |
| 3 | Service detail | fixed-price catalogue only at launch, stated on the screen |
| 4 | Phone → OTP | at the Book tap; 30s resend cooldown (`ErrOtpRateLimited` is a 429) |
| 5 | Address | pincode-first (drives serviceability + city), GPS pin, flat/house, optional landmark |
| 6 | Confirm & Book | `createBooking` → `transitionBooking(CONFIRM)`; cancel policy disclosed before the tap |
| 7 | **Live booking** (spine) | 60s cancel countdown from `cancellable_until` → `SEARCHING` → `ASSIGNED` technician card → `EN_ROUTE` → attest start → attest completion |
| 8 | Payment | UPI link via `getPayment`, post-completion |
| 9 | Review | `reviewBooking` |
| 10 | History | `listMyBookings`, two groups (Booked / Completed) per D4 |

### The technician link (one page, not an app)

SMS'd on assignment: `sethucare.in/j/<token>`. Four actions and a photo capture —
*On my way* → `DEPART`, *Arrived* → `ARRIVE`, before/after via `<input capture>` through the
existing signed-upload flow, *Work done* → `REQUEST_COMPLETION`. The start-code field stays for
the case where the customer cannot attest in-app. **`ESCALATE` is on this page too** — it is the
technician's only relief valve (sick, vehicle broken, wrong address, unsafe situation), and
without it a blocked job strands in `EN_ROUTE` forever.

No store release, no push, no Capacitor project, no auth build — the token is the auth, scoped to
one booking and expiring with it. It becomes the provider app in slice 2.

**Pricing.** "From ₹499" becoming ₹3,200 after diagnosis is the defining failure mode of Indian
home services and there is no re-quote flow. Launch restricts the catalogue to genuinely
fixed-price services. **Decided — the launch catalogue:** paid, fixed-price services (AC service and deep-clean, RO
service, geyser install). `ROADMAP.md` §1 seeds from warranty owners whose jobs price to zero, and
free demand from existing buyers validates almost nothing about willingness to pay a stranger for
home service. Warranty jobs are accepted but **tracked separately**, so the success metric —
paid conversion — means something.

**Cash.** Keep it off the in-app picker to steer hard to UPI, but do **not** pretend it is gone —
a customer will say "I'll pay cash" with a technician in their kitchen. Ops can already record
cash via `payment_method` on completion today; the only real gap is admin deposit-on-behalf
(item 11). Disabling the path entirely would push cash off-ledger, which is the exact unprovable
shrinkage the ledger exists to prevent, and would silently deviate from `ROADMAP.md` §6.

## Architecture

```
apps/customer/src/
  routes/          route table + auth guard
  pages/           routing target — reads params, picks layout, mounts a feature Screen
  layouts/         MobileShell — app bar + tab bar + scroll region; safe areas once
  features/<name>/ <X>Screen.tsx (owns use<X>() + the four-state switch)
                   <X>Body.tsx   (props-driven — the Storybook target)
                   <name>.{api,api.map,types,constants,fixtures}.ts
  components/      app-shared only (2+ features)
  lib/             env · http/apiError · query/queryClient
```

**Correcting v2:** it claimed dropping mocks forces a container/presentational split that
"roughly doubles the component count". Wrong on both counts. Admin already separates a
data-owning `<X>Screen.tsx` from props-driven bodies — **while having mocks** — so the split is
normal structure, not a cost of this decision, and the data-owning Screen is a ~40-line switch.
`pages/` stays a param-reader (`ENGINEERING-STANDARDS.md:101`), and `.fixtures.ts` is admin's
existing convention for exactly this.

**No `VITE_USE_MOCKS` branch.** Storybook is fed fixtures; the app always talks to the real API.
This avoids the mechanism that let a forgotten env var ship admin serving invented data under a
"Production" label.

## Shared primitives

Corrected again — v2 still over-promoted:

- **`Sheet` already has a `bottom` variant** in `ui-web`, documented as "the mobile filter
  sheet". Only drag-to-dismiss is new. **Do not flip `defaultVariants`** — every consumer passes
  `side` explicitly, so the flip is a silent behaviour change to a shared package for no benefit.
- **`OtpInput`** — new. `inputmode="numeric"` + `autocomplete="one-time-code"` (which also buys
  Android SMS autofill).
- **`AppBar` / `TabBar`** — new, mobile shell chrome.
- `StatusRail` and `PriceRow` stay in `features/` — **one consumer each** until the provider app
  exists, and `ENGINEERING-STANDARDS` §1.3 rule 3 says promotion needs two.

**`@sethu/domain` gains the booking state machine** — the thirteen states of
`internal/booking/state.go`, recording that `RESCHEDULED` is **unreachable under D1**. Mappers
must handle `state?: string | undefined`: huma sets `FieldsOptionalByDefault = true`, so every
generated field is optional and every enum parse is a narrowing site.

`lib/format` becomes shared (en-IN money, date, relative time, phone).

## Data flow

Polling — no websocket or SSE exists; the outbox is a 1-second DB poller:

| State | Interval |
|---|---|
| `SEARCHING`, first 2 min | ~3s |
| `SEARCHING`, thereafter | ~15s (manual assignment can take 5–30 min; do not burn battery) |
| `ASSIGNED`, `EN_ROUTE` | ~10s |
| `ARRIVED`, `IN_PROGRESS`, `AWAITING_COMPLETION` | ~15s |
| terminal | stop |

Plus refetch on focus and Capacitor `appStateChange`, and a **staleness indicator** — admin had
to fix exactly this bug (`5293874`).

**Mutations never retry.** 401 handling belongs in the client's response hook
(`ENGINEERING-STANDARDS` Part 9); note there is **no customer refresh endpoint** and `JWT_TTL`
defaults to **24h** (`internal/config/config.go:84`), so a daily forced re-OTP is the current
behaviour and needs a deliberate decision.

## Communications — a launch dependency with external lead time

`cmd/api/main.go:145` wires the generic notification sender as `NewLogSender` **unconditionally**;
only the OTP path uses real MSG91. Every status message — assigned, on the way, arrived — is
written to a log file and **never sent**. Push does not exist at all (`ChannelPush` is an
unimplemented enum, no FCM).

So without action, a customer learns their technician has arrived only if the app is foregrounded.
Each message needs its own **DLT template approval** — days to weeks of regulatory lead time,
**longer than the build**.

Automating dispatch puts DLT on the critical path **twice**: the customer's status messages, and
the technician's assignment SMS carrying the job link. The technician SMS is now load-bearing —
an automatically assigned job that nobody is told about is worse than a manually assigned one.
**Start both registrations before any code is written.**

## Trust, errors and safety

- **Technician card as an ID badge** — photo, employee id, "SETHU-CARE employee · background
  verified". This is the real differentiator against gig marketplaces. Ratings show "New" until
  earned, never a defaulted 5.0.
- **Tap-to-call support** on the live screen and on `ESCALATED`/`FAILED`. `ROADMAP.md` §5.3
  specifies the number; `/ops/tickets*` is 501 with no customer intake, so this is the only
  safety valve.
- `FAILED` → apology. **The goodwill credit needs a decision**: `IssueFailureCredit` writes a
  `CREDIT_ISSUED` row, but there is no `/me/credits` route and **nothing ever writes
  `CREDIT_REDEEMED`**. Either build read + redemption, or change the copy to a remedy ops can
  actually deliver.
- OTP errors: the backend **deliberately** collapses wrong-code and too-many-attempts into one
  401 so a caller cannot probe. The UI must not promise distinct messages without a contract
  change.
- **Offline: detect and block** transitions.

## Accessibility

`inputmode="numeric"` + `autocomplete="one-time-code"`; `aria-live` for the countdown and polled
state changes, never colour or motion alone; ≥44px targets; `prefers-reduced-motion`.

## i18n

`pnpm i18n:check` gates CI across en/hi/te, and `features/booking.json` **already contains
translated Hindi and Telugu copy** for history, payment and review. Language selection is on the
boot screen; real hi/te copy is a slice-1 deliverable.

## Storybook — in scope

`apps/customer` has no Storybook; the only `.storybook` in the repo is `packages/ui-web`. It is
stood up here because it is the **design review surface** for this slice, not a test: a story per
screen across all four data states is how the screens get approved before they are wired.

This is also what makes the "no `VITE_USE_MOCKS`" decision work — the four states are exercised
in stories rather than by reloading the app with a different env var.

## Tests — deferred to the end

Unit tests and the live-API e2e harness are **out of slice 1** by decision, and land as their own
slice once the screens have stopped moving. Recorded so the risk is visible rather than implied:

- `.github/workflows/frontend.yml` runs no tests at all today, so nothing regresses silently in
  CI either way — the gap is pre-existing, not created here.
- The e2e harness would have been the larger cost: it needs Postgres, migrations, seed, a Go
  build and the outbox worker added to that workflow, plus `seed.sql` has no reusable customer
  (one must be minted through the OTP flow with dev-echo on) and pins technicians to
  Bengaluru/Hyderabad. Deferring it is the right call regardless.
- What is being traded away: the mappers, the polling interval selector and the state-machine
  transition guard are the three places a silent regression is most likely, and they will be
  unguarded until the test slice lands. Worth revisiting if slice 1 runs long.

## Operations

Automating dispatch removes ops from the happy path, so the capacity ceiling that dominated v3 is
gone. What remains is genuinely exception work: escalations, rescue, refunds, cash deposit-on-
behalf, logging call attempts, and the tap-to-call support line.

Two things still need stating before launch: **declared service hours** (so the operating-hours
gate has a value), and **who answers the support number** during them — it is still the only
safety valve while `/ops/tickets*` is 501.

## Distribution

Ship the **web/PWA build first** for the demand test — the Vite SPA already exists and a short
link can go to the existing buyer list. A Capacitor store release needs Play review, listing,
screenshots, a privacy policy URL and Data Safety declarations, none of which is in this scope.

## Out of scope

Provider app, push notifications, service radius and widening rings, offers, profile, desktop
layouts, mid-job re-quote, ticketing, live technician position (nothing writes positions without
a provider app), share-status links (would need an unauthenticated tokenised endpoint, in direct
tension with item 1), and **all automated tests** — unit and e2e alike, by decision.

**Slice 2 — provider app**, replacing the link: today + online toggle + location staleness,
navigate deep-link, dual-OTP entry at the door, cash custody and deposit, earnings.
**Push is a prerequisite.**

**Slice 3 — dispatch tuning**: service radius and widening rings (there is no radius today — see
backend item 4), plus whatever the first few hundred real assignments teach.

## Open questions

1. **`ROADMAP.md` §5.2 vs `Booking-Workflow-Decisions.md` D3** — broadcast offers with
   first-accept-wins versus direct assignment with no accept step. This now matters *immediately*
   rather than in a later slice, because the dispatch worker implements one of them. D3 (direct
   assignment, no accept step) is what this spec builds, consistent with the workflow docs. Note
   the consequence: candidate ranking still scores `acceptance_rate`, a metric nothing can produce
   with no accept step, held at its `1.0000` default — so **launch dispatch effectively ranks on
   distance alone**. Worth deciding whether to drop that factor rather than leave it inert.
2. **Photographic assets do not exist**; no sourcing plan or budget. Hard weight budget needed —
   admin reached 146 KB gzip by removing weight. The one photograph worth paying for is the
   assigned technician's face.
3. **Razorpay credentials.** Without them `getPayment` degrades to a bare `upi://` intent with no
   webhook, so every payment needs a manual admin capture — more load on the ops desk. No QR is
   generated anywhere; rendering one is client work nobody has budgeted.
4. **Cloudinary vs S3/R2** — `ROADMAP.md` §10 says S3/R2; the code uses Cloudinary.
5. **Capacitor secure storage does not exist** — tokens sit in WebView localStorage on device.
6. **Acquisition.** Nothing states how a customer discovers the app. For a slice whose purpose is
   validating demand, this is the load-bearing omission.
