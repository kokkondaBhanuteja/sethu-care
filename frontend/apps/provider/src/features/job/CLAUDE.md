# apps/provider/src/features/job

Scope: The technician's job screen — the one screen this app is ultimately for. See
`apps/provider/CLAUDE.md` for the app-level rules — why this is a separate app, and the
deployment-risk note on the SPA fallback.

## TWO ROUTES, ONE SCREEN, ONE EXPLICIT CREDENTIAL PARAMETER

This feature is mounted on two different routes with two different credentials, and neither is ever
inferred from the URL:

- **`/jobs/:bookingId`** (`PROVIDER_ROUTES.jobPattern`, session) — a signed-in technician opens this
  from Today. `pages/JobPage.tsx` reads `bookingId` from its own `useParams()` and renders
  `<JobScreen credential={{ mode: "session", bookingId }} />`.
- **`/j/:token`** (`PROVIDER_ROUTES.jobLink`) — resolves a slice-1 per-job SMS link. **Nothing mints a
  new one any more**: the backend's `joblink.Service.IssueIfAbsent` had exactly one caller (the
  assignment consumer this app's push notification gate replaced), and once that consumer was
  swapped the wiring that would have let anything else call it (`ConsumerDeps.JobLinks`) was dead
  code, since removed — see `backend/internal/app/CLAUDE.md`. This route is kept ONLY so a link
  already sent before that change keeps resolving through rollout; the real fallback for a
  technician whose handset cannot sign in is ops reassigning the job to someone else, not a fresh
  break-glass link. `App.tsx`'s own route element for this path reads `token` from ITS
  `useParams()` and renders `<JobScreen credential={{ mode: "jobToken", token }} />`.

`JobScreen`'s `credential` prop (`JobScreenCredential`, in `JobScreen.tsx`) is the ONE place this
decision is made explicit — see that type's own comment. `JobScreen` never reads `location` or a
route param itself; it only ever acts on whichever credential its caller already decided on. This
is deliberate, not incidental: an earlier version of this design read the credential from
`location.pathname` inside the shared API client's `getToken()`, and removing that path-sniffing
without replacing it explicitly silently broke `/j/:token` — it compiled, routed, and typechecked
while 401ing on every request, because nothing attached the job token any more (commit `dc91db0`).
The fix made every break-glass call self-authenticating; this task's session route follows the same
rule in the other direction — its calls set NO header of their own, relying entirely on
`configureApiClient`'s global interceptor to attach the session token, exactly like every other
session route in this app.

## Contents

| File                    | Responsibility                                                                    |
| ----------------------- | ----------------------------------------------------------------------------------- |
| `job.api.ts`             | **The only data boundary**, in either mode. Break-glass functions (`fetchJob`, `applyJobAction`, `uploadWorkPhoto`) take a job token and attach it themselves; session functions (`fetchJobForSession`, `applySessionJobAction`, `uploadSessionWorkPhoto`) take no token at all. |
| `job.api.map.ts`         | Pure mappers — `toJobFromLink` (`JobResponse`, break-glass), `toJobFromBooking` (`BookingResponse`, session). Both converge on the same `TechnicianJob`. |
| `job.api.map.test.ts`    | Every mapping rule, both mappers — including the "actions come only from `allowed_actions`" rule and the session mapper's customer-contact mapping, now fixed (below). |
| `job.api.test.ts`        | Pins BOTH credential shapes against the real `configureApiClient` interceptor: the break-glass suite (unchanged since the interceptor fix) plus the Task 13 mirror suite proving the session functions carry the session token and set no header of their own — plus a third suite (IMPORTANT-4) proving a break-glass call's 401 does NOT invoke `onUnauthorized`, while a session call's still does — plus a fourth suite proving `configureApiClient` stays correct (one `Authorization` header, `onUnauthorized` still fires for a session 401) after being called twice. |
| `useJob.ts`              | The query, the two mutations (act, upload), and the OTP sheet's own state — every credential-mode branch lives here, factored out of `JobScreen.tsx` to keep that component render-only and under this app's `.tsx` ≤ 150-line cap. Exports `JobScreenCredential` (re-exported from `JobScreen.tsx` for its own prop type). |
| `JobScreen.tsx`          | Render-only: the four states (invalid credential, loading, error, loaded), the camera input, the OTP sheet. Takes `credential` as a prop and calls `useJob(credential)`; renders CONTENT ONLY, no outer shell. |
| `JobBody.tsx`            | The page body — props only |
| `JobStates.tsx`          | `JobSkeleton`, `JobInvalidLink` — content only, same reason as `JobScreen` |
| `OtpSheet.tsx`           | The technician's OTP fallback — the sheet a technician touches on every job. Task 15: `useBackButton` (`@sethu/core`) closes it on Android's back press instead of exiting the app, and declines while closed so the press falls through; `enableDragDismiss` on its `SheetContent` adds a native drag-to-dismiss gesture, honouring `prefers-reduced-motion`. |
| `downscale.ts`           | Canvas resize before upload                                                       |

There is no `JobPage`/`JobLinkRoute` component in this folder — see "Composed in `pages/`, and in
`App.tsx`" below.

## FIXED REGRESSION: the session route now shows the customer's name and phone

`GET /bookings/{id}` (`booking.Service.GetFor`/`DetailFor` on the backend) authorises the assigned
technician as a party, and now carries `customer_name`/`customer_phone` for that party too
(`bookingResponse` in `internal/httpapi/bookings.go`) — `toJobFromBooking` (`job.api.map.ts`) maps
them straight through, the same way `toJobFromLink` already did for the break-glass shape.

This used to be a real gap: `BookingResponse` carried neither field for any caller, so a technician
opening a job from Today — this route — landed at an address with nobody to call, strictly worse
than the SMS-link screen it replaced. **The Today row is not, and never was, a substitute**:
`TodayJob` (`features/today/today.types.ts`) has no phone field at all, and `TodayBody` never
renders one — only `customerName`. A claim to the contrary shipped in this file for a while; it was
never true and this screen — not the Today row — is where a technician looks before knocking, so the
fix belongs here, not there.

`customer_phone` still comes back genuinely absent when the customer has deleted their account
(`identity.DeleteAccount` anonymises rather than erases, since a technician can still be actively on
that job) — the backend blanks the scrubbed bookkeeping token rather than sending it, and
`toJobFromBooking`'s `?? ""` handles that the same way it already handles a field the wire simply
never populated. `JobBody.tsx` guards both `customerName` and `customerPhone` the same way in either
mode, so a genuinely absent field still omits its row rather than rendering it empty.

`quoted_total_paise` (session, paise) and `quoted_total` (break-glass, an already-formatted decimal
string) are also genuinely different shapes — `toJobFromBooking` runs the paise value through
`formatPaise` from `@sethu/domain`; `toJobFromLink` renders the break-glass string as-is, unchanged
from before this task.

## Composed in `pages/`, and in `App.tsx` — not here

This feature has no route-level component of its own. `pages/JobPage.tsx` is the session route's
composition point (`MobileShell`+`AppBar` with a back button to Today — see `pages/CLAUDE.md`);
`App.tsx`'s own `JobLinkRoute` function is the break-glass route's (a bare `<main>`, no chrome, no
back button — there is nowhere to go back to from an SMS link). Neither wrapper lives in this
folder: a feature does not import `react-router` for navigation ownership, and `JobScreen` itself
must stay usable from both without knowing which chrome wraps it.

## Business logic

- **Every button comes from the server's `allowed_actions`.** No client-side state machine. This is
  true in BOTH modes — `toJobFromLink`/`toJobFromBooking` both pass `allowed_actions` straight
  through with no derivation from `state`, and `job.api.map.test.ts` pins both.
- **ESCALATE is always visible while the job is live**, never in an overflow menu. When a technician
  cannot proceed — nobody home, wrong part, an unsafe situation — it is the only thing standing between
  them and abandoning the job silently. It is rendered apart from the flow actions because it is not a
  step in the sequence; it is the way out when the sequence cannot continue.
- **Photos are downscaled to 1600px before upload.** A 12MP phone JPEG is 3–6 MB and the person uploading
  it is standing in a stairwell on 3G. A resize failure returns the **original** rather than blocking: a
  slow upload beats no record of the work. Works identically in both modes — `downscaleImage` runs
  before `job.api.ts`'s upload call is chosen, so which mode is active never touches the resize step.
- **The photo is recorded only AFTER the bytes are stored.** Recording first would leave the booking
  pointing at a photo that does not exist — worse than no photo, because the manual-completion evidence
  gate counts it.
- **`capture="environment"`** asks for the rear camera rather than a gallery picker: the technician is
  photographing what is in front of them.
- **The file input resets after each pick**, so selecting the same file twice still fires a change event —
  otherwise a retry after a failed upload silently does nothing.
- **The customer's phone is a real `tel:` link.** Someone locked outside a building should not have to
  copy a number into their dialler. Only rendered when the wire actually sent one (see the fixed
  regression above — this is now true in both modes, not only break-glass). Carries the same
  `focus-visible:ring-2` treatment as every button in this app (Task 14 — it was the one interactive
  element in this feature relying on the browser's own default focus outline instead of this app's
  themed ring).
- **A job with no actions still renders.** A technician scrolling ten SMS threads for today's job must not
  meet an error screen.
- **One message for every auth failure on the break-glass route**, matching the backend: unknown,
  revoked, expired and reassigned all look identical, because telling an unauthenticated caller
  which check failed lets them probe for live tokens. The session route has no equivalent format
  check — react-router only matches `/jobs/:bookingId` when that segment is non-empty — so
  `hasValidCredential` is trivially true there; a session-route fetch failure instead falls through
  to the same `JobInvalidLink` via `job.isError`.
- **`VERIFY_COMPLETION` is the one action that earns a haptic** (`useJob.ts`'s `act` mutation,
  `tapFeedback("success")` — `@sethu/core`) — it is the action that actually moves the booking
  `AWAITING_COMPLETION` → `COMPLETED`; `DEPART`/`ARRIVE`/`REQUEST_COMPLETION`/`VERIFY_START` are
  steps along the way, not the finish, and do not fire one. See `packages/core/src/native/haptics.ts`.

## Boundaries

- `JobBody`/`JobStates` stay props-only and CONTENT-only (no outer `<main>`/shell) — the shell is
  each route's own to supply, and a component that owned its own full-page chrome could only be
  reviewed in one of the two contexts it actually renders in.
- `job.api.ts` never imports `../../lib/jobToken` or route params — `useJob.ts` is the only consumer
  of `isValidJobToken`, and only for the break-glass leg of its own `credential` check.
  `JobScreen.tsx` itself imports neither — it only calls `useJob(credential)`.
- `job.api.map.ts` never imports `@sethu/api-client`'s SDK functions, only its generated TYPES — pure
  mappers, no I/O, testable without a transport (mirrors `today.api.map.ts`/`account.api.map.ts`).

## Dependencies

`@sethu/api-client` (`getBooking`, `getJobByLink`, `transitionBooking`, `signPhotoUpload`,
`recordPhoto`, `normalizeError`, `ApiError`), `@sethu/domain` (`parseBookingState`, `BookingState`,
`formatPaise`), `@sethu/core` (`tapFeedback` — `useJob.ts`; `useBackButton` — `OtpSheet.tsx`),
`@sethu/i18n` (`jobs` namespace), `@sethu/ui-web` (`Button`, `Skeleton`, `Sheet*`,
`OtpInput`, `cn`), `@tanstack/react-query`, lucide-react, `../../lib/jobToken` (`useJob.ts` only).

## Impacted modules

`pages/JobPage.tsx` (new — the session route's composition point); `App.tsx` (`JobLinkRoute`
replaces the old direct `<JobScreen />` mount for `/j/:token`; the `jobPattern` route now resolves to
`JobPage` instead of a placeholder); `features/today/TodayBody.tsx` (rows now call
`PROVIDER_ROUTES.job(id)` via `onOpenJob`, wired from `pages/TodayPage.tsx`); `lib/jobToken.ts`'s file
comment (updated — the token is read by `App.tsx`'s `JobLinkRoute` now, not by this feature reading
its own route param).
