# Customer app + ops concierge — Slice 1

**Date:** 2026-07-29 (rewritten same day after technical + product review)
**Status:** design approved, implementation plan pending
**Supersedes:** the first draft of this file, which was wrong. See "What changed" below.

---

## What changed, and why

The first draft opened with *"the backend already serves 22 customer/provider operations — this
is a UI build, not a full-stack one."* **That was false**, and every downstream decision rested
on it. The error: the workflow docs mark steps `[live]`, which means *an endpoint exists*, not
*the flow works*. Verified against the code:

| First draft assumed | Verified reality |
|---|---|
| Dispatch assigns a technician | **No auto-dispatch exists.** `internal/app/consumers.go:57` subscribes `booking.confirmed → StartSearch` and stops; nothing subscribes to move `SEARCHING → ASSIGNED`. `internal/booking/permission.go:28` makes `ActionAssign` admin-only. `internal/httpapi/admin_bookings.go:480`: *"No auto-dispatch engine exists yet"* |
| `cancellable_until` drives the countdown | **The field does not exist** in the backend or the generated client, and there is no server-side window guard. A customer can legally `CANCEL` from `ARRIVED` today |
| The live screen shows technician, ETA, service | **`bookingResponse` is five fields** (`internal/httpapi/bookings.go:77-83`): `booking_id`, `order_id`, `state`, `quoted_total_paise`, `allowed_actions` |
| `createBooking` produces a confirmed booking | It produces a **`DRAFT`** (`db/migrations/00006:52`). `CONFIRM` is a second call |

The draft also cut the wrong axis. It argued "neither app alone completes a booking" — true of
the state machine, wrong about the business.

**The decisive fact: technicians are salaried employees.** `internal/booking/permission.go:14`
gives admin every transition, and the admin console is 39 routes done with assign, cancel,
redispatch and manual completion already built. With gig contractors a provider app is
mandatory — you cannot compel a contractor to work without one. With staff on payroll, a
technician takes a phone call for the first two hundred jobs. **Demand is the unvalidated risk;
supply is on the payroll.** `ROADMAP.md` §12 already states P1 launches on manual assignment.

## The slice

**Customer app + an ops concierge fulfilment path in the existing admin console.**
One app ships a working business. The provider app is slice 2, built on real operational data.

### Ops concierge — the terms

Ops advancing a job means the **customer reads the OTP to an operator over the phone** rather
than to the technician at the door. That is a genuinely weaker trust class than the design
intends, and it is accepted deliberately for the manual-assignment phase on these terms:

- It is a **disclosed mode** — the customer is told an operator is coordinating, not left to
  assume the technician is driving the app.
- Every concierge transition is **audited** with the operator's identity, exactly as admin
  mutations already are.
- It is **time-boxed** to the manual-assignment phase and retired when the provider app ships.

It is not a silent hack, and the spec records it so a later reader does not mistake it for the
intended trust model.

## Backend work — in scope, not assumed

This is not a UI-only slice. Each item ripples handler → `make openapi` → `pnpm api:generate`
in one PR, per the root CLAUDE.md contract rule.

1. **`cancellable_until` on the booking payload + a server-side cancel-window guard.**
   `internal/booking/permission.go:19` `CanPerform` is role-only and takes no time argument.
   Without the guard the 60-second rule is UI theatre the server does not enforce.
2. **Widen `bookingResponse`** to what the live screen needs: service name, address, scheduled
   technician (name, employee id, photo), state timestamps, and the payment reference.
3. **The Start code, delivered in-app** on the booking payload once the booking reaches
   `ARRIVED`. Fresh per booking (see "Job codes"). No endpoint returns a job OTP today.
4. **A job-OTP re-issue path.** `internal/verification/service.go:19-22` sets a 10-minute TTL
   and 5 attempts, and `IssueOTP` for `START` fires only from the `technician.arrived` outbox
   handler, which will not re-fire. Today, expiry or five wrong guesses makes the booking
   **unrecoverable** except by escalation. That is a designed dead-end, not an error message.
5. **`Idempotency-Key` on `transitionBooking`.** It currently accepts none
   (`TransitionBookingData` has `body` and `path` only). Also note `createBooking`'s key is
   Redis-backed and **degrades silently to no dedupe when Redis is absent** — and
   `docker-compose.yml` ships Postgres only.
6. **Technician identity fields.** `users` has no photo column and `technicians.rating`
   defaults to `5.00`, so the trust card would show a fabricated perfect score.
7. **Ownership check on `getBooking`.** The route carries `bearerSecurity()` with no role
   metadata and filters by id alone, so any authenticated user can poll any booking UUID.
   Pre-existing, but this slice makes it load-bearing.

## Screens

| # | Screen | Notes |
|---|---|---|
| 1 | Boot | session hydrate, **language picker** (en/hi/te) |
| 2 | Phone → OTP | `requestOtp` / `verifyOtp`; 30s resend cooldown (`ErrOtpRateLimited` is a 429) |
| 3 | Home / catalog | `listCategories` → `listServices` |
| 4 | Service detail | variant + price, **honest pricing** — see below |
| 5 | Address | GPS pin + map confirm, flat/house number, **landmark**; a wrong pin means wrong-distance dispatch |
| 6 | Confirm & Book | `createBooking` → `transitionBooking(CONFIRM)`; the 60s policy is disclosed **before** the tap |
| 7 | **Live booking** (spine) | countdown → `SEARCHING` → `ASSIGNED` → … → `COMPLETED`; technician card, in-app Start code, tap-to-call support, share-status link |
| 8 | Payment | UPI QR / link via `getPayment`; **cash is disabled for launch** — see below |
| 9 | Review | `reviewBooking` — a five-star tap; live endpoint, trivial screen |
| 10 | History | `listMyBookings`, two groups only (Booked / Completed) per D4 |

**Cash is disabled at launch.** Keeping `payment_method: CASH` while the provider app does not
exist would create a `CASH_CUSTODY` debt against a technician who can neither see nor discharge
it — unprovable shrinkage and a labour-relations problem on day one. Cash returns in slice 2
with the summary and deposit screens.

**Honest pricing.** "From ₹499" becoming ₹3,200 after diagnosis is the defining failure mode of
Indian home services, and there is no re-quote flow. Launch restricts the catalogue to genuinely
fixed-price services and says so on the service detail screen. A mid-job re-quote with customer
approval is later work.

### Ops concierge additions to the admin console

An "advance this job" strip on the existing booking detail: depart, arrive, enter start code,
work done, enter completion code. Five actions over `transitionBooking`, which admin may already
call. Plus the assign action already built.

## Job codes — fresh per booking, shown in-app

**This reverses the first draft's fixed-per-customer Start code.** The convenience wanted came
from showing the code **in-app**, not from making it **fixed** — so the fresh code delivered on
the polled booking payload gives the whole Rapido-style experience with none of the cost. SMS is
retained as the dead-phone fallback.

The argument that decided it, missed in the first draft: the **30-minute admin-verified
completion** path (`customer-workflow.md` §5) lets an admin close a job on the technician's own
photos and call log. A permanent Start code makes this chain available — self-start, photograph
anything, claim the customer is unreachable, wait 30 minutes, get paid. **The two OTP halves are
not independent: the completion bypass is gated on evidence whose credibility rests on the start
code.** Three further costs: it pushes the booking past `IN_PROGRESS`, after which ops can no
longer emergency-cancel; the Start OTP is the platform's only record that a specific person was
in a specific home at a specific time, which cuts both ways in a dispute; and the primary
segment is repeat warranty/AMC customers, so the set of technicians holding a permanent code
only grows, with no rotation path.

## Architecture

```
apps/customer/src/
  routes/          route table + auth guard
  pages/           the routing target — thin, reads params, composes features
  layouts/         MobileShell — app bar + tab bar + scroll region; safe areas once
  features/<name>/ <Screen>.tsx · use<Screen>.ts · <name>.{api,api.map,types,constants}.ts
  components/      app-shared only (2+ features)
  lib/             env · http/apiError · query/queryClient
```

`pages/` is mandatory — `ENGINEERING-STANDARDS.md:101` makes it the routing target and rule 5
states routes import pages and layouts only. The first draft omitted it.

**No `VITE_USE_MOCKS` branch.** Storybook is fed fixtures; the app always talks to the real API.
This avoids the mechanism that let a forgotten env var ship admin serving invented data under a
"Production" label.

**The consequence, stated properly this time:** a screen that owns its own query cannot take
data as props, so every screen splits into a **container** (`pages/`, owns the hook) and a
**presentational** component (`features/`, takes data). Stories target the presentational half.
This roughly doubles the component count and is the real cost of dropping the mock branch.

## Shared primitives

Corrected from the first draft, which listed things that already exist:

- **`Sheet` already exists** in `ui-web` with a `side` variant defaulting to `right`. This slice
  **extends** it with a bottom-sheet default and drag-to-dismiss; it is not a new component.
- **`OtpInput`** — new. Real inputs with `inputmode="numeric"` and
  `autocomplete="one-time-code"` (which also buys Android SMS autofill).
- **`AppBar` / `TabBar`** — new, mobile shell chrome.
- **`StatusRail`** — new; folds in admin's local `StepRail` later.
- **`PriceRow`** — new; must carry taxes and any visit fee, not just a total.

Deferred until the provider app gives them a second consumer: `JobCard`, `PhotoTile`.

**Two extractions:** `@sethu/domain` gains the booking state machine — the thirteen states of
`internal/booking/state.go`, noting that `RESCHEDULED` is **unreachable under D1** so nobody
builds UI for it. `lib/format` becomes shared (en-IN money, date, relative time, phone).

Mappers must handle `state?: string | undefined` — huma sets `FieldsOptionalByDefault = true`,
so every generated DTO field is optional and every domain-enum parse is a narrowing site.

## Data flow

Session through `@sethu/core`. Server state in TanStack Query only. Generated client throughout.

**Polling by state** — no websocket or SSE layer exists; the outbox is a 1-second DB poller:

| State | Interval |
|---|---|
| `SEARCHING` | ~3s |
| `ASSIGNED`, `EN_ROUTE` | ~10s |
| `ARRIVED`, `IN_PROGRESS`, `AWAITING_COMPLETION` | ~15s |
| terminal | stop |

Plus refetch on focus and Capacitor `appStateChange`. A **staleness indicator** is required —
the admin console already had to fix exactly this bug (`5293874`). Live technician position, if
shown, is a second poll against `technicianLocation`.

**Mutations never retry.** `Idempotency-Key` per submit attempt once the backend accepts it.

**401 handling in one place.** `packages/api-client` installs a request interceptor only;
`ENGINEERING-STANDARDS` Part 9 requires clearing the session and routing to login from the
response hook. There is **no customer refresh endpoint** (only `adminRefreshSession`), so a
long-lived session will hard-expire.

## Errors, trust and safety

- `FAILED` → apology + the auto-issued goodwill credit; never appears in history (D4)
- `ESCALATED` → *"We're personally arranging your technician"* **plus a tap-to-call number** —
  `ROADMAP.md` §5.3 specifies the number, and the first draft quoted the reassurance without it
- **Tap-to-call support on the live screen.** D2's 60-second window is only defensible because
  a support path exists, and `/ops/tickets*` is 501 with no customer-side intake. A `tel:` link
  is the only safety valve until ticketing exists
- **Share-status link** — the cheapest high-value safety feature for a customer home alone
- **Technician card as an ID badge** — photo, employee id, "SETHU-CARE employee · background
  verified". Ratings show "New" until earned rather than a defaulted 5.0
- OTP errors: the backend **deliberately collapses** wrong-code and too-many-attempts into one
  401 (`internal/identity/service.go:32-34`) so a caller cannot probe. The UI must not promise
  three distinct messages without a contract change
- **Offline: detect and block, do not queue** transitions. Photos may queue but must be
  re-signed on flush — Cloudinary signatures are minted over `{folder, timestamp}` and expire

## i18n

Absent from the first draft entirely. `pnpm i18n:check` gates CI across en/hi/te, and
`features/booking.json` and `features/jobs.json` **already contain translated Hindi and Telugu
copy** for history, payment and review — the screens the first draft cut. Language selection is
on the boot screen; real hi/te copy is a slice-1 deliverable, not a follow-up.

## Accessibility

`inputmode="numeric"` + `autocomplete="one-time-code"` on OTP fields; an `aria-live` region for
the countdown and polled state changes, with the countdown never the sole signal; ≥44px targets;
`prefers-reduced-motion` on the countdown ring.

## Testing

`apps/customer` has **zero test infrastructure** and **no Storybook** — the only `.storybook` in
the repo is `packages/ui-web`. Both are stood up from scratch here, and Storybook is the review
artifact the whole no-mock decision rests on.

- **Storybook** — a story per screen across all four data states
- **Unit** — mappers, the server-time countdown derivation, the polling interval selector, the
  state-machine transition guard
- **E2E with a seeded database** — reuse `backend/db/seed.sql`, which already seeds categories,
  services, variants, an online technician and addresses. The happy path must drive an **admin
  token** for assignment and the concierge transitions, because nothing else can
- **Frontend CI runs no tests today** (`.github/workflows/frontend.yml` is typecheck, lint,
  format only). A live-API suite needs Postgres, migrations, seed, a Go build and the outbox
  worker added to that workflow — infrastructure with no precedent in this repo

## Out of scope

Provider app, auto-dispatch, push notifications, cash custody and deposit, earnings, offers,
profile, desktop layouts, mid-job re-quote, ticketing.

**Slice 2 — provider app**, on real operational data: today + online toggle + location
staleness, job detail with navigate deep-link and **`ESCALATE`** (the technician's only relief
valve), dual-OTP entry, photos, UPI QR, cash custody and deposit. **Push notifications are a
prerequisite** — no device-token table, no FCM, and `ChannelPush` is an unimplemented enum, so
D3's "the job simply appears with a push notification" is currently unbuildable.

**Slice 3 — auto-dispatch**, tuned on P1's manual-assignment data, per `ROADMAP.md` §4.4.

## Open questions

1. **`ROADMAP.md` §5.2 and `Booking-Workflow-Decisions.md` D3 contradict each other** —
   broadcast offers with first-accept-wins versus direct assignment with no accept step. D3 won
   in the workflow docs, but the candidate ranking still scores `acceptance_rate`, a metric
   nothing can now produce, held at its `1.0000` default. **Launch dispatch therefore ranks on
   distance alone.** This should be reconciled before slice 3.
2. **Photographic assets do not exist**, and there is no sourcing plan or budget. Components
   take image props so files drop in later, but a hard weight budget is needed — admin reached
   146 KB gzip first paint by removing weight. Recommendation: the one photograph worth paying
   for is the assigned technician's real face.
3. **Cloudinary vs S3/R2** — `ROADMAP.md` §10 specifies S3/R2; the code uses Cloudinary.
4. **Capacitor secure storage does not exist yet** — `packages/core/src/session/storage.ts` says
   "once the bridge lands", so tokens sit in WebView localStorage on device.
5. **Photo retention and phone masking.** `JobResponse` returns `customer_phone` raw, and work
   photos are images of the inside of a customer's home with no retention policy — relevant
   under the DPDP Act 2023. Decide before slice 2 ships photos to technicians.
