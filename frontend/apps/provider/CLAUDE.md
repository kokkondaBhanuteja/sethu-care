# apps/provider

Scope: The provider (technician) surface. **Slice 1 was ONE PAGE**: the job opened from an SMS link,
the token in the URL the entire credential. **Slice 2 lands the real app**: phone+OTP session
sign-in, the route table, the session guard, and Storybook (Task 8); today's jobs (Task 9); the push
permission gate (Task 12, this change, ships BEFORE Task 10 on purpose — Task 10's availability
switch consumes this task's hook); availability and location (Task 10); the account screen — cash
standing (read-only), the clearing log, language, sign-out (Task 11); the real job screen, now
reachable from a signed-in session at `/jobs/:bookingId` as well as the slice-1 `/j/:token` link
(Task 13) — see "TWO CREDENTIALS" below.

Purpose: let a technician sign in once and run their whole day from this app — see today's jobs,
open one, depart/arrive/photograph/complete/escalate it, manage their account — rather than holding
a fresh per-job SMS link. Flows: `docs/workflows/provider-workflow.md`.

## Slice 2 skeleton (session sign-in, routes, guard)

Task 10 adds `src/features/availability/` (the online/offline switch + foreground location
writes), `src/lib/toast/toastStore.ts` and `src/components/states/Toaster.tsx` (this app's first
mutation needed a failure surface a `QueryBoundary` cannot provide — since promoted to
`@sethu/ui-web`, Task 17, once apps/customer needed the identical thing: the queue is now
`src/lib/toast.ts` + the package's `queueToast()`, see the table below), and adds a `MutationCache`
to `src/lib/queryClient.ts`. Review of that same task added `src/pages/` — this app's first
cross-feature composition layer, replacing a `TodayScreen.tsx` that had been importing
`features/availability/` and `features/push/` directly from inside `features/today/` — and moved
the location watch into `pages/AuthenticatedLayout.tsx` so it survives navigation between screens
instead of dying with whichever one used to hold it. See each folder's own `CLAUDE.md`.

| Path                                    | What it is                                                                 |
| ---------------------------------------- | --------------------------------------------------------------------------- |
| `src/routes/routes.constants.ts`         | `PROVIDER_ROUTES` — the only place a provider URL is written. No `TABS`: see its own comment. |
| `src/routes/RequireSession.tsx`          | The guard: redirects to `PROVIDER_ROUTES.signIn` with `state.from` unless a session is `"authenticated"`. |
| `src/features/auth/`                     | Phone → OTP → session. Sends `audience: "technician"` (Task 1's find-only gate). See its own `CLAUDE.md`. |
| `src/features/auth/session.store.ts`     | The ONE credential for the routine flow — zustand + the `@sethu/core` storage adapter, under `sethu.provider.session` (a provider-specific key; see the file's comment). |
| `src/lib/queryClient.ts`                 | `createProviderQueryClient()` — factored out of `main.tsx`. Now also wires an optional `MutationCache.onError` hook (Task 10), so `main.tsx` can route every failed mutation in this app to a toast. |
| `src/lib/errorCopy.ts` / `src/components/states/ErrorState.tsx` | Mirror the customer app's — never render `ApiError.message`. |
| `src/lib/toast.ts` / `src/components/states/Toaster.tsx` | This app's failed-WRITE surface (Task 10) — a failed READ already renders in place via `QueryBoundary`. The queue and the renderer are `@sethu/ui-web`'s promoted `queueToast()`/`<Toaster>` now (Task 17, once apps/customer carried the identical pair); `lib/toast.ts` only resolves an `ApiErrorCode` to translated text before calling `queueToast()`, and `Toaster.tsx` only supplies this app's `dismissLabel`/`bottomOffsetRem={1}`. |
| `src/App.tsx`                            | The route table: sign-in, a NESTED route (`today`/`jobPattern`/`account` share one `RequireSession`+`RequirePushPermission`+`AuthenticatedLayout` parent — `/` resolves to `pages/TodayPage.tsx`, `account` to `pages/AccountPage.tsx` (Task 11), `jobPattern` to `pages/JobPage.tsx` (Task 13)), `notificationsRequired` (the real `PushRequiredScreen`, deliberately NOT wrapped in `RequirePushPermission`), the `/j/:token` break-glass route (Task 13's own `JobLinkRoute`, a bare `<main>` around `JobScreen`), and the invalid-link catch-all. `usePushNotificationListeners()` is mounted here, unconditionally, alongside session hydration, and `<Toaster />` sits beside `<Routes>` (Task 10). |
| `src/pages/TodayPage.tsx`                | (Task 10) Route target for `/` — composes `features/today/` + `features/availability/` + `features/push/`, and (Task 13) supplies `TodayBody`'s `onOpenJob` (navigates to `PROVIDER_ROUTES.job(id)`). See `src/pages/CLAUDE.md`. |
| `src/pages/AccountPage.tsx`              | (Task 11) Route target for `/account` — composes `features/account/` (cash, clearing log, language, sign out, build stamp) + `features/availability/` (`standing`, reused, not a second query). No longer reads `features/auth/session.store.ts` — the self-deposit suppression that used to need its `name` is now server-side. See `src/pages/CLAUDE.md`. |
| `src/pages/JobPage.tsx`                  | (Task 13) Route target for `/jobs/:bookingId` — reads `bookingId` from its own route param and renders `MobileShell`+`AppBar` (back to Today) around `features/job/JobScreen.tsx`, given an explicit `{ mode: "session", bookingId }` credential. See `src/pages/CLAUDE.md`. |
| `src/pages/AuthenticatedLayout.tsx`      | (Task 10) The parent element for the today/job/account nested route. Renders only `<Outlet />`; exists so `useOnlineLocation` survives navigation between those three screens rather than dying with one screen's mount. See `src/pages/CLAUDE.md`. |
| `src/features/today/`                    | The technician's first screen after signing in — today's jobs, split active/completed, with an empty state that tells offline apart from online-with-no-work. No cross-feature imports (Task 10 moved its screen composition to `pages/TodayPage.tsx`). Each row opens `PROVIDER_ROUTES.job(id)` via an `onOpenJob` prop (Task 13). See its own `CLAUDE.md`. |
| `src/features/push/`                     | Whether this technician can receive a job at all: the permission gate, the blocking screen, and device-token registration. `usePushPermission()`'s `isBlocking` is the hook Task 10's availability switch also consumes (via `pages/TodayPage.tsx`). See its own `CLAUDE.md`. |
| `src/features/availability/`             | (Task 10) The online/offline switch (`GET`/`POST /me/availability`) and foreground-only location writes (`POST /me/location`) that make going online mean something to dispatch. See its own `CLAUDE.md`. |
| `src/features/account/`                  | (Task 11) The account screen's data: cash standing (`GET /me/cash`, read-only — no deposit action) and the clearing log — self-deposit receiver-name suppression is now server-side, see its own `CLAUDE.md`. Language switching and sign-out wiring live here too. |
| `src/routes/RequirePushPermission.tsx`   | The gate: redirects to `PROVIDER_ROUTES.notificationsRequired` whenever `usePushPermission().isBlocking` is true. See `src/routes/CLAUDE.md`. |
| `src/lib/signOut.ts`                     | `signOutAndUnregisterDevice()` — THE sign-out entry point. Unregisters this device's push token BEFORE clearing the session, so the next technician to hold the handset does not receive the previous one's job notifications. `main.tsx`'s `onUnauthorized` already routes through it. |
| `src/lib/technicianStanding.ts`          | `TechnicianStanding` — the technician's admin standing (`ACTIVE`/`SUSPENDED`/`BLOCKED`). Promoted here because `features/availability/` and `features/account/` both need the exact same union and used to duplicate it instead. |
| `src/components/states/QueryBoundary.tsx`| The four data states, added alongside `today/` (the first feature here that needs the full boundary). Mirrors the customer app's. |

## The job screen: two routes, one screen (Task 13)

| Path                          | What it is                                                      |
| ----------------------------- | --------------------------------------------------------------- |
| `src/lib/jobToken.ts`         | `isValidJobToken` — validates the `/j/:token` break-glass credential before it goes out. Persists **nothing**. Read by `App.tsx`'s `JobLinkRoute`, not by `JobScreen` itself any more. |
| `src/features/job/job.api.ts` | The only data boundary, in EITHER mode: break-glass functions (`fetchJob`, `applyJobAction`, `uploadWorkPhoto`) take the job token explicitly and attach it as that call's own `Authorization` header; session functions (`fetchJobForSession`, `applySessionJobAction`, `uploadSessionWorkPhoto`) take no token at all — the global interceptor attaches the session token. |
| `src/features/job/job.api.map.ts` | Pure mappers — `toJobFromLink` (break-glass' `JobResponse`), `toJobFromBooking` (session's `BookingResponse`, which now also carries `customer_name`/`customer_phone` for the assigned technician — see that function's own comment and `features/job/CLAUDE.md`'s "FIXED REGRESSION" note). Both converge on one `TechnicianJob`. |
| `src/features/job/downscale.ts` | Canvas resize before upload — identical in both modes                          |
| `src/features/job/JobBody.tsx` | The page body — props only                                           |
| `src/features/job/JobStates.tsx` | `JobSkeleton`/`JobInvalidLink` — content only, no outer shell        |
| `src/features/job/JobScreen.tsx` | Data owner: the query, the mutations, the camera input. Takes an explicit `credential` prop (`JobScreenCredential`) — see below — and renders content only, no shell of its own. |
| `src/pages/JobPage.tsx`       | The session route's composition point: reads `bookingId` from its own route param, wraps `JobScreen` in `MobileShell`+`AppBar`. |

`JobScreen` is mounted in two places with two different shells, and neither reads a route param
itself any more: `pages/JobPage.tsx` (`/jobs/:bookingId`) and `App.tsx`'s `JobLinkRoute`
(`/j/:token`) each read their OWN route's param and hand `JobScreen` an explicit credential prop.

## ONE CREDENTIAL PER CALL — no path-sniffing, anywhere, in either direction

Slice 1's `getToken()` read the job token from `location.pathname`, because the SMS link WAS the
credential. That is gone for the routine flow: `main.tsx`'s `getToken` reads
`useSession.getState().token` from the session store, full stop.

This is not a simplification for its own sake. `configureApiClient` installs a **module-level**
interceptor, and TanStack Query does not cancel background refetches on navigation — a request
dispatched just before a route change can have its token resolved *after* it. A `getToken()` that
inspected the path could attach a job token to `/me/jobs`, 401 it, and sign the technician out
through an unrelated navigation. Reading one value from one store closes that off by construction.

**THE WORST DEFECT IN THIS PLAN CAME FROM GETTING THIS WRONG ONCE.** Removing path-sniffing from
`getToken` without replacing it explicitly silently broke `/j/:token` — it compiled, routed,
typechecked and passed six gates while returning 401 on every request, because nothing attached the
job token any more (commit `dc91db0`). The fix made break-glass calls explicitly
self-authenticating; Task 13's session route is the same rule applied in the OTHER direction — its
calls set no header of their own, so only the global interceptor's session token can ever
authenticate them.

The one deliberate exception to `getToken` itself is `/j/:token` (`PROVIDER_ROUTES.jobLink`), kept so
a link already sent before the push cutover keeps resolving — nothing mints a NEW one any more (the
backend wiring that would let anything issue one was dead code and has been removed; see
`backend/internal/app/CLAUDE.md` and `src/features/job/CLAUDE.md`). The real fallback for a
technician with a dead handset is ops reassigning the job, not a fresh link. `getToken` STILL never
returns this value and
never inspects the URL — `App.tsx`'s `JobLinkRoute` reads the token via react-router's
`useParams()` (the param for the route IT is mounted on) and passes it to `JobScreen` as an explicit
`{ mode: "jobToken", token }` credential; `features/job/job.api.ts` attaches it as EACH call's own
`Authorization` header, explicitly, via the generated client's per-request `headers` option.
`@sethu/api-client`'s `configureApiClient` interceptor cooperates: it leaves an already-set
`Authorization` header alone rather than overwriting it with the session token, so the explicit
header wins even for a technician who also happens to have an active session. See
`src/lib/jobToken.ts`'s file comment and `src/features/job/CLAUDE.md`.

## Why this is a separate app, not a route in apps/customer

`configureApiClient` installs a **module-level** request interceptor. A job page inside the customer
bundle would have to reassign that shared global to swap a session token for a URL token — which is
exactly the shape that attaches the wrong bearer to the wrong request and leaks one customer's
booking to another's technician. A separate bundle gets its own module instance and the question
never arises.

## RECORDED EXCEPTION: one raw `fetch`

The "no raw fetch" boundary below has exactly one exception, and it is deliberate. Work photos go
`signPhotoUpload` → **raw POST to Cloudinary** → `recordPhoto`. The generated client describes our API; it
cannot describe a third party's upload endpoint. Routing the bytes through our own backend instead would
put every photo of every job across our servers for no benefit — a signed direct upload exists precisely so
they do not. The upload URL is built from the `cloud_name` in the signature response; that response carries
credentials, not a URL.

The photo is **recorded only after the bytes are stored**. Recording first would leave the booking pointing
at a photo that does not exist — worse than no photo, because the manual-completion evidence gate counts it.

## Other rules

- **Every button comes from the server's `allowed_actions`.** No client-side state machine.
- **ESCALATE is always visible while the job is live**, never in an overflow menu. When a technician cannot
  proceed — nobody home, wrong part, an unsafe situation — it is the only thing between them and
  abandoning the job silently.
- **Photos are downscaled to 1600px before upload.** A 12MP phone JPEG is 3–6 MB, and the person uploading
  it is standing in a stairwell on 3G. A resize failure returns the ORIGINAL rather than blocking: a slow
  upload beats no record of the work.
- **`capture="environment"`** asks for the rear camera rather than a gallery picker — the technician is
  photographing what is in front of them.
- **The customer's phone is a real `tel:` link.** Someone locked outside a building should not have to copy
  a number into their dialler.

## DEPLOYMENT RISK — read before shipping

`/j/*` needs an **SPA fallback** on whatever serves this build. Without it every SMS link 404s on first
load — the link arrives by SMS and is opened cold, so the host's first sight of that path is a full page
load, not a client-side route. With the session routes now live, the same fallback covers them too (a
technician re-opening `/account` from a home-screen bookmark is the same cold-load shape) — nothing in
this repo will catch a missing one: the build succeeds, the tests pass, and it fails only in production.

`public/_redirects` covers Netlify and Cloudflare Pages and is inert elsewhere, so it costs nothing to
keep. **If you deploy anywhere else, configure the equivalent** — the file lists nginx, Caddy, Vercel,
Apache and S3+CloudFront forms.

## Native platform behaviour (Task 15)

- **Android's hardware back button.** `registerAndroidBackButton()` (`@sethu/core`) is called once,
  in `main.tsx`, alongside `stampPlatform()`. `OtpSheet.tsx` (`features/job/`) is the one screen-level
  consumer of `useBackButton()` in this app — it closes the sheet on a back press instead of letting
  it exit the app, and declines while closed so the press falls through. See
  `packages/core/src/native/CLAUDE.md`.
- **Haptics, exactly three moments, all in this app**: `features/auth/SignInScreen.tsx` (OTP
  accepted, `tapFeedback("success")`), `features/availability/useAvailability.ts` (going online,
  server-confirmed, `tapFeedback("light")`), `features/job/useJob.ts` (`VERIFY_COMPLETION` succeeds —
  the action that actually reaches `COMPLETED` — `tapFeedback("success")`). Nowhere else; see
  `packages/core/src/native/haptics.ts`'s own comment before adding a fourth.
- **Status bar** — `useStatusBarSync("light")` in `App.tsx`, re-applied on resume.
- **Keyboard** — `configureNativeKeyboard()` in `main.tsx`; `capacitor.config.ts` sets
  `Keyboard.resize: KeyboardResize.Native` so the OTP/phone fields are not covered on a small Android
  handset.
- **`OtpSheet` feels native** — `enableDragDismiss` on its `SheetContent` (drag the grab handle down
  to dismiss, `prefers-reduced-motion` honoured) alongside the back-button wiring above.
- **`PushRequiredScreen`/`PushRequiredBody`** now branch on `currentPlatform() === "web"`: the denied
  state's "Open Settings" button is a no-op there (`push.settings.ts`'s `openAppSettings` cannot
  deep-link a browser's site-permissions panel), so it is replaced with instructional text
  (`pushRequired.deniedExplainerWeb`) instead of a button that visibly does nothing on a mandatory,
  unskippable screen.

## Native configuration and the device pass (Task 14)

`cap sync` was finally run on a machine with Xcode (the previous task could only add
`@capacitor/haptics`/`keyboard`/`status-bar`/`push-notifications` to `package.json` — it had no
native toolchain to sync them into `ios/`/`android/`). The resulting diff is small and mechanical:
`ios/App/Podfile`(`.lock`) gained the four new pods, `android/app/capacitor.build.gradle` +
`android/capacitor.settings.gradle` gained the four new Gradle modules. An `xcodebuild -sdk
iphonesimulator` build of the synced project succeeds. Android has no SDK on this machine, so only
the file-level sync (not a Gradle build) was verified — see the Task 14 report.

**Two native permission declarations `cap sync` does NOT add**, needed because
`@capacitor/geolocation` and `@capacitor/push-notifications` ship with empty/near-empty manifests of
their own (the consuming app must ask):
- `ios/App/App/Info.plist`: `NSLocationWhenInUseUsageDescription` — without it, requesting location
  permission (`features/availability/useOnlineLocation.ts`) crashes the app on a real device rather
  than showing the OS prompt.
- `android/app/src/main/AndroidManifest.xml`: `ACCESS_FINE_LOCATION`, `ACCESS_COARSE_LOCATION`
  (geolocation) and `POST_NOTIFICATIONS` (push — a runtime permission since Android 13/API 33; this
  app's `targetSdkVersion` is 35, so without the manifest declaration
  `PushNotifications.requestPermissions()` has nothing to request and the OS prompt never appears).

Neither addition needs the Firebase project or Apple Push key that Steps 5–6 are blocked on — they
are plain native config, not credentials.

**Accessibility/polish sweep**: `AvailabilitySwitch`'s hit area grew to 44px (`size-11`) around its
visually-smaller pill, plus an `aria-live="polite"` region that speaks the online/offline state on
ANY change, not only a press the same screen reader made (ops forcing this technician offline while
backgrounded is the case a `role="switch"`'s own `aria-checked` announcement does not cover) — see
`features/availability/CLAUDE.md`. The job screen's `tel:` link gained the same focus ring every
button already has. `lib/useIsOnline.ts` (new, mirrors `apps/admin`'s own) blocks sending/resending
an OTP with no network and says so, rather than failing after a round trip — see
`features/auth/CLAUDE.md`. `vite.config.ts` gained the same vendor-chunk split (`react`/`router`/
`query`) `apps/customer` and `apps/admin` already had — this app was shipping its entire bundle
(react, router, query, every feature) as one chunk with no vendor split at all, which is most of why
first paint (`index` chunk + CSS) measured above `docs/admin-console-status.md`'s 146 KB gzip
precedent even though this is the smaller app. The split does not shrink the total (no route in this
app is `React.lazy`-loaded, so nothing is deferred past first paint) but puts the rarely-changing
vendor code in its own cacheable chunk, same as the other two apps. See the Task 14 report for actual
gzip numbers before/after.

## Dependencies

`@sethu/{api-client,core,domain,i18n,tokens,ui-web}`, react-router, @tanstack/react-query, zustand
(the session store only, since Task 17 — the toast queue moved to `@sethu/ui-web`'s `toastQueue.ts`),
lucide-react. `@capacitor/*` stays
for slice 2's native builds, now including `@capacitor/push-notifications` (Task 12),
`@capacitor/app` (resume detection + the Android Settings deep link, also Task 12; Task 10's
`useOnlineLocation` reuses its `resume`/`pause` events — see `src/features/push/CLAUDE.md`),
`@capacitor/geolocation` (Task 10 — foreground location watch, see
`src/features/availability/CLAUDE.md`), and — Task 15 — `@capacitor/haptics`, `@capacitor/keyboard`,
`@capacitor/status-bar` (all consumed through `@sethu/core`'s `src/native/`, not imported directly
here, except `@capacitor/keyboard`'s `KeyboardResize` enum in `capacitor.config.ts`).

Boundaries: never import other apps; **no raw fetch except the recorded Cloudinary upload above**; no
hardcoded text or visual values; camera and location integrations go through `src/lib/`, not inline;
**no path-sniffing** to choose a credential (see above) — `getToken` only ever returns the session
store's value, for every route including `/j/:token`; that route's own credential is attached
explicitly, per call, in `job.api.ts`, never through `getToken`. `JobScreen` itself takes its
credential as a prop and never reads a route param or `location` to decide its own mode. **Never log
a device token** — it is a bearer credential for a device.

Impacted modules: the technician's whole slice-2 experience, now including the real job screen at
`/jobs/:bookingId` (Task 13); the `jobs` i18n namespace (real hi/te translations) for the job screen,
and the `provider` namespace (sign-in + today's-jobs + push-gate + account + job-title copy, English
placeholders for hi/te behind the same recorded exception as `live` — see
`packages/i18n/CLAUDE.md`). Task 10's availability switch is a direct downstream consumer of
`features/push/usePushPermission.ts`'s `isBlocking`. Task 11 adds `src/lib/env.ts` (`APP_BUILD`) and
`src/vite-env.d.ts`, mirroring `apps/customer`'s build-stamp plumbing — `vite.config.ts` and
`.storybook/main.ts` both define `__APP_VERSION__` now, not just the latter. Task 13 adds
`src/pages/JobPage.tsx` and wires `features/today/TodayBody.tsx`'s rows to it.
