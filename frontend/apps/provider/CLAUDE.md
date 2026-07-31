# apps/provider

Scope: The provider (technician) surface. **Slice 1 was ONE PAGE**: the job opened from an SMS link,
the token in the URL the entire credential. **Slice 2 lands the real app**: phone+OTP session
sign-in, the route table, the session guard, and Storybook (Task 8); today's jobs (Task 9); the push
permission gate (Task 12, this change, ships BEFORE Task 10 on purpose — Task 10's availability
switch consumes this task's hook); availability and location (Task 10); the account screen — cash
standing (read-only), the clearing log, language, sign-out (Task 11) — Task 13 builds the rest (the
real job screen) on top.

Purpose: let a technician sign in once and run their whole day from this app — see today's jobs,
open one, depart/arrive/photograph/complete/escalate it, manage their account — rather than holding
a fresh per-job SMS link. Flows: `docs/workflows/provider-workflow.md`.

## Slice 2 skeleton (session sign-in, routes, guard)

Task 10 adds `src/features/availability/` (the online/offline switch + foreground location
writes), `src/lib/toast/toastStore.ts` and `src/components/states/Toaster.tsx` (this app's first
mutation needed a failure surface a `QueryBoundary` cannot provide), and adds a `MutationCache` to
`src/lib/queryClient.ts`. Review of that same task added `src/pages/` — this app's first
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
| `src/lib/toast/toastStore.ts` / `src/components/states/Toaster.tsx` | This app's failed-WRITE surface (Task 10) — a failed READ already renders in place via `QueryBoundary`. Mirror the customer app's. |
| `src/App.tsx`                            | The route table: sign-in, a NESTED route (`today`/`jobPattern`/`account` share one `RequireSession`+`RequirePushPermission`+`AuthenticatedLayout` parent — `/` resolves to `pages/TodayPage.tsx`, `account` to `pages/AccountPage.tsx` (Task 11); `job` is still Task 13's placeholder body), `notificationsRequired` (the real `PushRequiredScreen`, deliberately NOT wrapped in `RequirePushPermission`), the `/j/:token` break-glass route, and the invalid-link catch-all. `usePushNotificationListeners()` is mounted here, unconditionally, alongside session hydration, and `<Toaster />` sits beside `<Routes>` (Task 10). |
| `src/pages/TodayPage.tsx`                | (Task 10) Route target for `/` — composes `features/today/` + `features/availability/` + `features/push/`. See `src/pages/CLAUDE.md`. |
| `src/pages/AccountPage.tsx`              | (Task 11) Route target for `/account` — composes `features/account/` (cash, clearing log, language, sign out, build stamp) + `features/availability/` (`standing`, reused, not a second query) + `features/auth/session.store.ts`'s `name` (the self-deposit suppression). See `src/pages/CLAUDE.md`. |
| `src/pages/AuthenticatedLayout.tsx`      | (Task 10) The parent element for the today/job/account nested route. Renders only `<Outlet />`; exists so `useOnlineLocation` survives navigation between those three screens rather than dying with one screen's mount. See `src/pages/CLAUDE.md`. |
| `src/features/today/`                    | The technician's first screen after signing in — today's jobs, split active/completed, with an empty state that tells offline apart from online-with-no-work. No cross-feature imports (Task 10 moved its screen composition to `pages/TodayPage.tsx`). See its own `CLAUDE.md`. |
| `src/features/push/`                     | Whether this technician can receive a job at all: the permission gate, the blocking screen, and device-token registration. `usePushPermission()`'s `isBlocking` is the hook Task 10's availability switch also consumes (via `pages/TodayPage.tsx`). See its own `CLAUDE.md`. |
| `src/features/availability/`             | (Task 10) The online/offline switch (`GET`/`POST /me/availability`) and foreground-only location writes (`POST /me/location`) that make going online mean something to dispatch. See its own `CLAUDE.md`. |
| `src/features/account/`                  | (Task 11) The account screen's data: cash standing (`GET /me/cash`, read-only — no deposit action), the clearing log, and the self-deposit name suppression. Language switching and sign-out wiring live here too. See its own `CLAUDE.md`. |
| `src/routes/RequirePushPermission.tsx`   | The gate: redirects to `PROVIDER_ROUTES.notificationsRequired` whenever `usePushPermission().isBlocking` is true. See `src/routes/CLAUDE.md`. |
| `src/lib/signOut.ts`                     | `signOutAndUnregisterDevice()` — THE sign-out entry point. Unregisters this device's push token BEFORE clearing the session, so the next technician to hold the handset does not receive the previous one's job notifications. `main.tsx`'s `onUnauthorized` already routes through it. |
| `src/components/states/QueryBoundary.tsx`| The four data states, added alongside `today/` (the first feature here that needs the full boundary). Mirrors the customer app's. |

## Slice 1 shape (still current for the job screen itself)

| Path                          | What it is                                                      |
| ----------------------------- | --------------------------------------------------------------- |
| `src/lib/jobToken.ts`         | `isValidJobToken` — validates the `/j/:token` break-glass credential before it goes out. Persists **nothing**. |
| `src/features/job/job.api.ts` | The only data boundary: fetch, transition, photo upload — each call takes the job token explicitly and attaches it as that call's own `Authorization` header |
| `src/features/job/downscale.ts` | Canvas resize before upload                                    |
| `src/features/job/JobBody.tsx` | The page — props only                                           |
| `src/features/job/JobScreen.tsx` | Data owner: the query, the mutations, the camera input        |

Task 13 rewires the job screen onto the session-authenticated `/jobs/:bookingId` route; until then
`features/job/` is untouched and still only reachable via `/j/:token`.

## ONE CREDENTIAL — no path-sniffing, anywhere

Slice 1's `getToken()` read the job token from `location.pathname`, because the SMS link WAS the
credential. That is gone for the routine flow: `main.tsx`'s `getToken` reads
`useSession.getState().token` from the session store, full stop.

This is not a simplification for its own sake. `configureApiClient` installs a **module-level**
interceptor, and TanStack Query does not cancel background refetches on navigation — a request
dispatched just before a route change can have its token resolved *after* it. A `getToken()` that
inspected the path could attach a job token to `/me/jobs`, 401 it, and sign the technician out
through an unrelated navigation. Reading one value from one store closes that off by construction.

The one deliberate exception is `/j/:token` (`PROVIDER_ROUTES.jobLink`), retained as an ops
break-glass for a broken handset. `getToken` STILL never returns this value and never inspects the
URL — `JobScreen` reads the token via react-router's `useParams()` (the param for the route it is
mounted on) and `features/job/job.api.ts` attaches it as EACH call's own `Authorization` header,
explicitly, via the generated client's per-request `headers` option. `@sethu/api-client`'s
`configureApiClient` interceptor cooperates: it leaves an already-set `Authorization` header alone
rather than overwriting it with the session token, so the explicit header wins even for a technician
who also happens to have an active session. See `src/lib/jobToken.ts`'s file comment.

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

## Dependencies

`@sethu/{api-client,core,domain,i18n,tokens,ui-web}`, react-router, @tanstack/react-query, zustand
(the session store, and — Task 10 — `lib/toast/toastStore.ts`), lucide-react. `@capacitor/*` stays
for slice 2's native builds, now including `@capacitor/push-notifications` (Task 12),
`@capacitor/app` (resume detection + the Android Settings deep link, also Task 12; Task 10's
`useOnlineLocation` reuses its `resume`/`pause` events — see `src/features/push/CLAUDE.md`), and
`@capacitor/geolocation` (Task 10 — foreground location watch, see
`src/features/availability/CLAUDE.md`).

Boundaries: never import other apps; **no raw fetch except the recorded Cloudinary upload above**; no
hardcoded text or visual values; camera and location integrations go through `src/lib/`, not inline;
**no path-sniffing** to choose a credential (see above) — `getToken` only ever returns the session
store's value, for every route including `/j/:token`; that route's own credential is attached
explicitly, per call, in `job.api.ts`, never through `getToken`. **Never log a device token** — it is
a bearer credential for a device.

Impacted modules: the technician's whole slice-2 experience; the `jobs` i18n namespace (real hi/te
translations) for the job screen, and the `provider` namespace (sign-in + today's-jobs + push-gate +
account copy, English placeholders for hi/te behind the same recorded exception as `live` — see
`packages/i18n/CLAUDE.md`). Task 10's availability switch is a direct downstream consumer of
`features/push/usePushPermission.ts`'s `isBlocking`. Task 11 adds `src/lib/env.ts` (`APP_BUILD`) and
`src/vite-env.d.ts`, mirroring `apps/customer`'s build-stamp plumbing — `vite.config.ts` and
`.storybook/main.ts` both define `__APP_VERSION__` now, not just the latter.
