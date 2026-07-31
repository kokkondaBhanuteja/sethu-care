# Slice 2 — The provider app

**Status:** design approved 2026-07-31 · supersedes the one-page job link as the technician's primary surface

## What this is

`apps/provider` is currently one screen: a job opened from an SMS link, where the token in the URL is
the entire credential. That was correct for slice 1 — there was no technician app, and dispatch had to
reach someone. It is not a product a technician can work from. They cannot see what is next, cannot go
online or offline, and cannot see the cash they are holding.

Slice 2 makes it their app: log in, control availability, work through the day's jobs, and see what
they owe the office.

## What this is NOT

**There are no earnings.** The roadmap is explicit — technicians are salaried employees, and
"no commission engine, no payouts, no technician settlement. Entire subsystem deleted." The existing
`jobs.earnings` copy describes **cash custody**: money held *for* the company, awaiting deposit. It is
a liability the technician is carrying, not income. Every screen and every string treats it that way.

Also out, deliberately: job history beyond today, background location, scheduled jobs.

## The starting position — verified, not assumed

Slice 1's spec opened on a false premise ("the backend is done"), which cost a rewrite. This one was
checked endpoint by endpoint.

**Already exists and works:** `GET /me/jobs` · `POST /me/availability` · `POST /me/location` ·
`GET /me/cash` · `POST /me/cash/deposit` · `POST /auth/otp` + `/auth/verify` ·
`POST /bookings/{id}/transitions` · the photo signing and recording pair · `GET /bookings/{id}`, which
a technician session can already read because `GetFor` treats the assigned technician as a party.

**Does not exist, and this slice adds it:** the technician read behind `GET /me/profile`, and device-token
registration plus a push sender (§2, §3).

**`GET /me/profile` is two backend additions, not one.** Online and leave state live in `technicians`,
which `providerops` owns; admin standing lives in `provider_admin_states`, which `adminaccount` owns.
Neither package may read the other's tables, so this is a read in each plus one handler that composes
them — budget it as such.

**Not installed:** any Capacitor plugin beyond core. Geolocation and push notifications are added here;
nothing else is.

---

## 1. Authentication

### Session login replaces the link

The technician logs in once with phone and OTP and **stays logged in**.

**Session longevity is the design, not an afterthought.** A technician who must re-authenticate each
shift meets the OTP system every morning — and shift-start is exactly when every company's transactional
SMS traffic peaks and DLT throttling bites. A delayed code then makes them unable to go online, which
makes them invisible to dispatch: not ranked badly, *absent*. Slice 1 never had that failure mode,
because the link worked without authenticating anything.

So: log in once per device, and hold the session open with the refresh endpoint built in slice 1. OTP is
then a first-install event, not a daily one.

**Break-glass:** ops can bring a technician online from the console. Without it, a technician who cannot
authenticate has no path back into the roster except a phone call to someone who also has no button to
press.

### One credential, because push replaces the SMS

Slice 1's `/j/:token` link was both a notification and a credential. Push takes over the notification
role entirely (§2), so the link leaves the routine flow — and with it goes the two-credential problem.

This matters more than it sounds. A path-sniffing `getToken()` — job token on `/j/`, session token
elsewhere — races with in-flight requests: `configureApiClient` installs a **module-level** interceptor
and TanStack Query's background refetches are not cancelled on navigation, so a request dispatched just
before a route change can have its token resolved *after* it. A job token attached to `/me/jobs` 401s,
`onUnauthorized` fires, and the technician is signed out by an unrelated navigation. Deleting the second
credential deletes the race.

`internal/joblink` and the `/j/:token` route **stay in the codebase**, but not as a break-glass anyone
can still reach for: **nothing mints a new job link any more.** `joblink.Service.IssueIfAbsent`'s one
caller was the assignment consumer this section's push notification replaced (§2); once that consumer
was swapped, `ConsumerDeps.JobLinks`/`JobLinkBaseURL` (the wiring that would have let something call
it) were dead code — assigned in `cmd/api/main.go`, read by nothing — and have since been removed. A
technician whose handset is broken or lost gets no fresh `/j/:token` link from anywhere in this system;
**the actual fallback is ops reassigning the job to a different technician**, which `providerops`
already supports and does not require inventing a link-issuing endpoint for. What DOES stay working:
links already sent before this change keep resolving — the package, the `/jobs/link` endpoint, its auth
middleware path, and the `/j/:token` route are all untouched, so nothing in the wild breaks. The app
never sniffs the path to choose a credential either way.

**A second reason to retire it:** a link opened by the wrong technician (forwarded, misdirected) does not
merely fail — it performs every action *as the technician it was minted for*, and the audit trail
attributes the photos and the completion to the wrong person.

### RBAC: the shared login endpoint must stop registering people

What exists today:

| Role | Login | Registration |
|---|---|---|
| Admin | `/admin/auth/*` — password + 2FA + trusted devices. Already fully separate. | Bootstrapped / provisioned |
| Technician | `/auth/otp` + `/auth/verify` — shared | `ProvisionTechnician`, on application approval |
| Customer | `/auth/otp` + `/auth/verify` — shared | **Implicit — created on first OTP** |

Registration is already per-role and admin login is already separate. The hole is that the *shared
login endpoint also performs registration*: `findOrCreateCustomer` writes a CUSTOMER row for any phone
it does not recognise. In the provider app, a technician who mistypes one digit gets a successful
login, a junk customer account, and an empty app.

**Fix — `POST /auth/verify { phone, code, audience }`** where audience is `customer` or `technician`:

- `customer` → find-or-create, exactly as today. Self-registration is correct for customers.
- `technician` → **find only.** An unknown phone is refused and **no row is written.**
- **absent → `customer`.** This is not a detail to settle in review. Every installed customer build
  omits the field, so any other default — required, or defaulting to `technician` — breaks sign-in for
  every existing user the moment it deploys, and the failure is a generic OTP error that looks like a
  bad code. The field is optional in the schema with `customer` as its documented default.

**The demo bypass needs the same gate.** `internal/identity/service.go:157` calls `findOrCreateCustomer`
directly on the demo-account path, bypassing the branch above. Gating only the ordinary path leaves the
account-creation hole open through a second door.

**It goes on VERIFY, not on the OTP request**, and that placement is the whole point:
`findOrCreateCustomer` runs inside `VerifyOTP`. An audience on the request would be checked at a moment
when nothing is created, and the account would still appear one call later.

**The OTP request stays identical for both audiences** — same response, same timing, whether or not the
number belongs to a technician. Refusing early would save an SMS, but it would turn `/auth/otp` into an
oracle for "is this number staff", which is exactly the enumeration the generic error below exists to
prevent. Sending a login code to a stranger's phone costs one SMS and creates no account; confirming
which numbers are technicians costs more.

**The refusal is the generic `ErrOtpInvalid`**, identical to a wrong code or an expired one.

A client could of course send `audience: customer` from the provider app, but that only reaches
ordinary customer self-registration, which is open to anyone already — there is no escalation in it.

The client also checks `role === "TECHNICIAN"` after verify and refuses anything else — defence in
depth, and it catches a correctly-provisioned customer opening the wrong app.

---

## 2. Push notifications — the only routine channel

A technician learns about a job by push, the way a Rapido rider does. The assignment SMS is retired.

**Why not both.** Push and SMS fail differently — push on permission and stale tokens, SMS on carrier and
DLT — so a belt-and-braces argument exists. It is rejected because two channels for one event means two
code paths, two failure surfaces, and a technician who eventually learns one of them is redundant and
stops reading it. It also keeps the assignment message on the DLT critical path, which today has weeks of
external lead time and blocks nothing else.

**Notification permission is therefore a HARD REQUIREMENT.** If push is the only way work arrives, a
technician who declined the iOS prompt is invisible with no symptom — they sit online all day and wonder
why the phone is quiet. So:

- The app asks at first launch after sign-in, explaining what it is for before the OS prompt.
- If permission is denied or later revoked, the app shows a **blocking state**: you will not receive jobs,
  here is how to turn it on, with a deep link to Settings. Availability cannot be switched on from that
  state, because being online without a way to be told is worse than being offline.
- The blocking state is re-checked on resume, since permission changes outside the app.

**What this needs, and cannot be finished without:**

- An **Apple Push Notification key** (`.p8`, key id, team id).
- A **Firebase project** and `google-services.json` for Android.
- `@capacitor/push-notifications`, plus native config in both projects — neither of which has ever been
  run on a physical device.

**Backend:** a `device_tokens` table (user, platform, token, last seen), registration and de-registration
endpoints, and a sender wired to the existing `booking.assigned` outbox consumer that today sends the SMS.
The outbox already guarantees at-least-once with an idempotency record, so the push send inherits that.

**A stale token is not an error.** Tokens rotate and devices are wiped; a send that fails with
`Unregistered` deletes the row rather than retrying. A token that fails for any other reason is retried by
the outbox, like every other consumer.

## 3. `GET /me/profile` — the backend read

`POST /me/availability` is **write-only**. There is no way to read the technician's own state, and
every fallback is wrong:

- Assume offline → an online technician sees "offline", toggles it, and goes offline.
- Assume online → the same error in reverse; they believe work is coming and it is not.
- Remember it locally → drifts, and is *actively* wrong after ops acts. `providerops` can force a
  technician offline, suspend them, or block them.

Returns the technician's own `online` flag and their admin standing.

**Standing earns its place.** A suspended technician today sees an app where work simply stops
arriving, with no explanation — indistinguishable from a quiet day or a broken dispatcher. "Your
account is suspended — contact ops" is the difference between a known state and a support call.

**The standing ENUM only — never the reason code, never the ops note.** `SuspendReason` includes
`fraud_suspected`, and `standingSnapshot.Note` is ops free-text. Echoing either tells a technician
under investigation that they are under investigation, which defeats the point of the suspension and
hands them time to act. The app shows the state and "contact ops", and nothing further.

**`on_leave` is dropped.** No code path anywhere writes it, so it would ship as a field that is always
false — worse than absent, because the next person builds a leave banner on a value that never changes.
It returns when something sets it.

**Refetch policy:** on mount and on app resume. Ops actions land while the app is backgrounded, and
resume is the moment the technician is about to trust what they see.

---

## 4. Screens

Today-first, **no tab bar**. A technician does three to six jobs a day and is usually mid-job; a
permanent 56px strip spent on two screens they open once a day is the wrong trade.

| Route | Screen |
|---|---|
| `/sign-in` | Phone + OTP, audience `technician`. Reuses `OtpInput`. |
| `/` | Today's jobs. Availability switch in the app bar. |
| `/jobs/:bookingId` | The job — the existing `JobBody`, `OtpSheet` and photo upload, unchanged. |
| `/account` | Availability, cash owed and its clearing log, language, sign out, build stamp. |
| `/notifications-required` | The blocking state when push permission is missing (§2). |
| `/j/:token` | Kept only so links already sent keep resolving; not part of the routine flow, and nothing mints a new one — see §1. |

**Availability lives in the app bar, not buried in Account.** It is the control that decides whether
work arrives at all; a technician who cannot see at a glance that they are offline is a technician
wondering why the phone is quiet.

**Today's list keeps jobs completed today.** `/me/jobs` returns active work only, so a job would vanish
the instant it was completed. The ordinary case that breaks: the customer rings back an hour later about
the work done this morning, and the technician has no way to reach the address, the notes, or the photos
they just took. Completed-today rows stay, visually settled, below the active ones. Anything older is
history, which this slice does not build.

---

## 5. Cash: the technician sees what they owe and cannot clear it

P1's hardest exit criterion is "cash custody reconciles to zero gap". Slice 1 shipped
`POST /me/cash/deposit`, which lets the technician mark their own cash deposited — the one number the
business measures, attested by the person holding the money.

**The app shows the outstanding balance and does not offer a deposit action.** Clearing is done by
whoever physically receives the envelope, through the admin deposit-on-behalf path. Every clearing then
has an accountable second party.

The endpoint stays for a later slice; the app simply does not call it. The cost is real friction — a
technician cannot clear their own balance from the field — and that is the correct friction for cash.

### A balance with no history is not accountable

Read-only is right; read-only *and* opaque is not. A technician hands over ₹3,400 in the morning, the
number does not move until an admin gets to it, and they have no way to tell "not yet recorded" from
"not recorded at all" — nor to prove, tomorrow, what they already paid. That is precisely the dispute
the cash-custody exit criterion exists to prevent, reproduced inside the app.

So the screen shows the outstanding balance **and the recent clearings that produced it** — date,
amount, and who received it. The data already exists: `ledger_entries` carries the `CASH_DEPOSIT` rows
written by the deposit-on-behalf path. This is a read, not a new ledger.

---

## 6. Location: foreground only, while ONLINE

`@capacitor/geolocation`, updating while the app is open **and the technician is online** — not while a
job is active.

**The trigger is the whole point, and getting it wrong makes the feature inert.** The population dispatch
has to rank is the *idle online* technician — someone with no job, waiting. Tying updates to "a job is
active" would leave `last_lat`/`last_lng` stale for exactly the technicians being ranked, and it would
fail silently: the plugin ships, the permission prompt appears, and dispatch ranks on nothing anyway.
Online is the correct trigger because online is the state in which being findable matters.

**Why this matters now:** `technicians.last_lat` / `last_lng` are NULL in production because the only
writer needs a technician session slice 1 never issued. `ListDispatchCandidates` orders by
`COALESCE(located.metres, 1e12) ASC` **first** (`db/queries/dispatch.sql:78-81,101`), so today every
eligible technician sorts at the same sentinel and the distance join ranks on nothing — dispatch picks
arbitrarily. A session makes the writer possible, which turns dispatch from arbitrary to
distance-ranked. That is the largest quality win available in this slice, and it is a side effect of
logging in.

**Background tracking is explicitly rejected.** It needs background-location permission on both stores
with review justification, drains battery, and means continuously tracking a salaried employee through
their shift. That is a policy decision with legal and morale consequences, and the dispatch model does
not need it. Foreground-only degrades honestly: no fix, no ranking signal, exactly today's behaviour.

---

## 7. Shared shell — a refactor, not a move

`MobileShell`, `AppBar` and `ActionBar` move from `apps/customer` to `@sethu/ui-web`, because apps
cannot import apps.

**They are not already props-only, and budgeting this as a move would under-cost it.** `AppBar.tsx:4`
and `TabBar.tsx:4` both import `@sethu/i18n`, which the package's contract forbids outright — a
component that resolves its own copy cannot be reviewed in Storybook in three locales, which is the
whole reason the contract exists. Every string becomes a prop, and the apps pass translated text in.

**`TabBar` stays in `apps/customer`, and `MobileShell` takes the tab bar as a slot.** `TabBar.tsx:7`
imports `TABS` from `apps/customer/src/routes/routes.constants` — an app-local route table that has no
business in a shared package, and that the provider app does not have. Rather than genericise a
component this app never renders, `MobileShell` accepts `tabBar?: ReactNode`: customer passes its
`TabBar`, provider passes nothing, and the shell keeps its existing rule that tabs and an action bar
are mutually exclusive.

That also settles it honestly. The earlier reasoning — "TabBar comes along so nobody copies it" — was
an engineering tidiness argument dressed as a product one. The slot removes the dependency instead of
relocating it.

---

## 8. Testing

Slice 1 shipped the customer app with no tests by decision. This slice does not repeat that:

- The mappers (jobs, cash, profile) — the money-formatting bug in slice 1 was found by hand, and is
  exactly the class a mapper test catches.
- The availability state machine, including the ops-forced-offline case and the
  permission-missing case, where going online must be refused.
- The audience rule on the backend: a `technician` audience with an unknown phone must write **no row**;
  an **absent** audience must behave exactly as `customer` does today.
- `/me/profile` must not leak the suspend reason or the ops note — asserted on a suspended fixture with
  both fields populated.
- Storybook states for every new screen, and the job screen keeps the ones it has.

---

## 9. Deployment

**One cloud: GCP, `asia-south1` (Mumbai).** Firebase Hosting for the three SPAs and the landing page,
Cloud Run for the Go API, Cloud SQL for PostgreSQL with PostGIS, and FCM for push.

Firebase alone cannot host this — there is no relational store behind it, and the dispatch ranking is a
PostGIS query. Cloud SQL is GCP rather than Firebase, so "entirely Firebase" is not on the table.

**Why GCP over AWS.** FCM is Google, and push is now how a technician learns work exists — running
compute elsewhere puts the credential and the sender in different clouds, with a second IAM model and a
second place to look when a notification does not arrive. Cloud Run also fits a Go monolith with no
cluster, load balancer or task definitions to maintain. AWS `ap-south-1` is the stronger Indian region
in absolute terms, and would be the right call for multi-region or managed Kafka; for one city and one
binary that edge does not cash out. Azure is ruled out absent an existing Microsoft relationship.

**No frontend/backend split.** Three of the four frontends are static Vite builds, so there is no
hosting decision for them at all. The landing page is the only candidate for a second vendor, and only
if it needs SSR — if it can be statically exported it joins the others on Firebase Hosting and the
question disappears. Adding a vendor buys a second deploy pipeline and a second DNS surface; it must
earn that.

**The dispatch worker must run exactly once, and Cloud Run autoscales.** Deploy the same image as two
services: the API autoscaling with `SETHU_DISPATCH_ENABLED=false`, and a worker pinned at
min = max = 1 with it true. The flag exists from slice 1, so this costs deploy configuration and no code.

**Pin the API at `min-instances=1` as well.** Scale-to-zero means the first request after an idle period
pays a cold start, and it lands on a customer opening the app. Go starts fast enough that this is
sub-second rather than severe, but there is no reason to spend it.

Firebase Hosting rewrites also resolve the `/j/*` SPA fallback that slice 1 recorded as an open
deployment risk.

Budget roughly **$55–80/month** before traffic — Cloud SQL is the bulk, plus the two pinned Cloud Run
instances. Hosting and FCM are effectively free at this scale. Verify against current pricing.

## 10. Exit criteria

A provisioned technician can install the app, log in on their own phone, grant notification permission,
go online, be **told by a push notification** that a job has been dispatched to them, drive it to
completion, see the cash they are holding and what they have already handed over, and go offline —
with no customer account created anywhere along the way.

**No SMS is sent for the assignment.** The login OTP still goes by SMS — that is the one message a
technician receives, once per device, and retiring it would mean building a second authentication
channel. What is retired is the per-job SMS, which push replaces.

A technician who denies notification permission cannot go online, and is told why.
