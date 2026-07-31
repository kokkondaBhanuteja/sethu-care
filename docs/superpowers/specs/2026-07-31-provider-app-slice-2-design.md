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

Also out, deliberately: job history, push notifications, background location, scheduled jobs.

## The starting position — verified, not assumed

Slice 1's spec opened on a false premise ("the backend is done"), which cost a rewrite. This one was
checked endpoint by endpoint.

**Already exists and works:** `GET /me/jobs` · `POST /me/availability` · `POST /me/location` ·
`GET /me/cash` · `POST /me/cash/deposit` · `POST /auth/otp` + `/auth/verify` ·
`POST /bookings/{id}/transitions` · the photo signing and recording pair · `GET /bookings/{id}`, which
a technician session can already read because `GetFor` treats the assigned technician as a party.

**Does not exist, and this slice adds it:** `GET /me/profile` (see below).

**Not installed:** any Capacitor plugin beyond core. Geolocation is added here; nothing else is.

---

## 1. Authentication

### Session login replaces the link

The technician logs in once with phone and OTP and stays logged in. The SMS link keeps working as the
fallback for a dead or borrowed handset.

**The two credentials never fight.** `getToken()` returns the job token when the path is `/j/:token`,
and the session token otherwise. One rule, in one place. It preserves the link's borrowed-phone
property — that path still persists nothing — while the app itself carries a real session.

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

## 2. `GET /me/profile` — the one backend addition

`POST /me/availability` is **write-only**. There is no way to read the technician's own state, and
every fallback is wrong:

- Assume offline → an online technician sees "offline", toggles it, and goes offline.
- Assume online → the same error in reverse; they believe work is coming and it is not.
- Remember it locally → drifts, and is *actively* wrong after ops acts. `providerops` can force a
  technician offline, suspend them, or block them.

Returns the technician's own `online`, `on_leave`, and admin standing.

**Standing earns its place.** A suspended technician today sees an app where work simply stops
arriving, with no explanation — indistinguishable from a quiet day or a broken dispatcher. "Your
account is suspended — contact ops" is the difference between a known state and a support call.

---

## 3. Screens

Today-first, **no tab bar**. A technician does three to six jobs a day and is usually mid-job; a
permanent 56px strip spent on two screens they open once a day is the wrong trade.

| Route | Screen |
|---|---|
| `/sign-in` | Phone + OTP, audience `technician`. Reuses `OtpInput`. |
| `/` | Today's jobs. Availability switch in the app bar. |
| `/jobs/:bookingId` | The job — the existing `JobBody`, `OtpSheet` and photo upload, unchanged. |
| `/account` | Availability, cash owed (read-only), language, sign out, build stamp. |
| `/j/:token` | Unchanged. |

**Availability lives in the app bar, not buried in Account.** It is the control that decides whether
work arrives at all; a technician who cannot see at a glance that they are offline is a technician
wondering why the phone is quiet.

---

## 4. Cash: the technician sees what they owe and cannot clear it

P1's hardest exit criterion is "cash custody reconciles to zero gap". Slice 1 shipped
`POST /me/cash/deposit`, which lets the technician mark their own cash deposited — the one number the
business measures, attested by the person holding the money.

**The app shows the outstanding balance and does not offer a deposit action.** Clearing is done by
whoever physically receives the envelope, through the admin deposit-on-behalf path. Every clearing then
has an accountable second party.

The endpoint stays for a later slice; the app simply does not call it. The cost is real friction — a
technician cannot clear their own balance from the field — and that is the correct friction for cash.

---

## 5. Location: foreground only

`@capacitor/geolocation`, updating while the app is open and a job is active.

**Why this matters now:** `technicians.last_lat` / `last_lng` are NULL in production because the only
writer needs a technician session slice 1 never issued. `ListDispatchCandidates` has a distance join
that consequently ranks on nothing — dispatch picks arbitrarily among eligible technicians. A session
makes the writer possible, which turns dispatch from arbitrary to distance-ranked. That is the largest
quality win available in this slice, and it is a side effect of logging in.

**Background tracking is explicitly rejected.** It needs background-location permission on both stores
with review justification, drains battery, and means continuously tracking a salaried employee through
their shift. That is a policy decision with legal and morale consequences, and the dispatch model does
not need it. Foreground-only degrades honestly: no fix, no ranking signal, exactly today's behaviour.

---

## 6. Shared shell

`MobileShell`, `AppBar`, `TabBar` and `ActionBar` move from `apps/customer` to `@sethu/ui-web`. Apps
cannot import apps, and these are already props-only, so it is a move plus a barrel export.

`TabBar` comes along even though this app does not use it. Leaving one of a four-piece set behind is
how the next person ends up copying it.

---

## 7. Testing

Slice 1 shipped the customer app with no tests by decision. This slice does not repeat that:

- The mappers (jobs, cash, profile) — the money-formatting bug in slice 1 was found by hand, and is
  exactly the class a mapper test catches.
- The availability state machine, including the ops-forced-offline case.
- The audience rule on the backend: a `technician` audience with an unknown phone must write **no row**.
- Storybook states for every new screen, and the job screen keeps the ones it has.

## 8. Exit criteria

A provisioned technician can log in on their own phone, go online, receive an automatically dispatched
job, drive it to completion, see the cash they are holding, and go offline — with the SMS link still
working for the same job on a borrowed handset, and no customer account created anywhere along the way.
