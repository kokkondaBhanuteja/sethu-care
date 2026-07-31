# apps/provider/src/features/availability

Scope: The technician's online/offline switch, and the location writes that make going online mean
something to dispatch. Not the today screen (`features/today/`) and not push permission
(`features/push/`) — this feature exposes a props-only switch and two hooks; it does not know which
screen mounts them or what `isPushBlocked` came from. `pages/TodayPage.tsx` and
`pages/AuthenticatedLayout.tsx` are what compose this feature with those two.

Purpose: A technician is either **available for a job** or not, and — while available — dispatch
needs to know roughly where they are. This feature owns both halves of that: `GET /me/profile`'s
`online`/`standing`, `POST /me/availability`, and the foreground-only location watch that keeps
`POST /me/location` current for as long as the technician is online and looking at the app.

## Contents

| File                          | Responsibility                                                                 |
| ------------------------------ | --------------------------------------------------------------------------------- |
| `availability.api.ts`          | **The only data boundary.** `fetchAvailability` (GET /me/profile), `postAvailability` (POST /me/availability), `postLocation` (POST /me/location). `standing` is typed via `../../lib/technicianStanding.ts`'s `TechnicianStanding` — the wire enum, no reason code. |
| `availability.constants.ts`    | The query key, and `LOCATION_WRITE_THROTTLE_MS` (60s).                          |
| `useAvailability.ts`           | The switch's data: `{online, standing, isPending, setOnline}`, optimistic with rollback. |
| `useOnlineLocation.ts`         | `shouldTrackLocation` (pure) and the hook that starts/stops a `watchPosition` from it. |
| `AvailabilitySwitch.tsx`       | Props-only control (+ `resolveAvailabilityAction`, pure) — lives in the app bar. |
| `AvailabilitySwitch.stories.tsx` | Every combination of online/standing/push-blocked/busy, framed in the app bar. |

## Business logic

### Decoupled from `/me/jobs` on purpose

`features/today/today.api.ts` used to fetch `/me/jobs` and `/me/profile` together via
`Promise.all`, so a `myProfile` failure blanked the whole today screen even when jobs loaded fine —
and once this feature existed to own availability, that today read no longer even displayed
`isOnline` for a non-empty job list. This feature now owns `GET /me/profile` as its own TanStack
Query, entirely independent of today's jobs query. `pages/TodayPage.tsx` composes both, but a
failure here never blocks jobs from rendering — see `features/today/CLAUDE.md`.

### The switch refuses to go online, in two different ways, for two different reasons

`resolveAvailabilityAction` (in `AvailabilitySwitch.tsx`) is the one place this is decided:

- **Push permission missing** — `isPushBlocked` (a plain prop; `AvailabilitySwitch` never imports
  `features/push/` itself, `pages/TodayPage.tsx` reads `usePushPermission().isBlocking` and passes
  it down) → tapping routes to `PROVIDER_ROUTES.notificationsRequired` instead of toggling. Being
  online with no way to be told is worse than being offline — the technician would sit available all
  day wondering why the phone is quiet.
- **Standing is not `ACTIVE`** (`SUSPENDED` or `BLOCKED`) → tapping is a no-op; the switch's own
  `title`/`aria-label` explains why. There is no dedicated screen to route to here, unlike push.

**The backend does NOT reject `POST /me/availability` for a restricted technician** —
`identity.Service.SetAvailability` (`backend/internal/identity/service.go`) flips `is_online`
unconditionally; `providerops.Suspend`/`Block` (`backend/internal/providerops/standing.go`) do not
touch availability at all (only `ForceOffline` does, and only as an admin action). What actually
keeps a suspended or blocked technician out of work is `ListDispatchCandidates`
(`backend/db/queries/dispatch.sql`), which excludes anyone with a matching row in
`provider_admin_states` regardless of `is_online`. So the client-side refusal here is the ONLY place
this is enforced for the technician's own toggle — mirrored honestly rather than assumed: going
"online" while restricted would be a lie the switch tells on the technician's behalf, since dispatch
will never rank them either way.

**Going OFFLINE is always allowed**, regardless of push permission or standing —
`resolveAvailabilityAction` returns `"toggle"` whenever `online` is already `true`. There is nothing
to refuse in that direction.

### Optimistic update, rollback on failure, toast from the app-wide MutationCache

`useAvailability`'s mutation flips the cached `online` value immediately (`onMutate`) and rolls it
back on failure (`onError`) — see that file's own comment. It does **not** show a toast itself:
`apps/provider/src/lib/queryClient.ts`'s `MutationCache.onError` does that for every mutation in
this app, keyed off `error.code` (`lib/errorCopy.ts`), never `error.message`.

**Going online fires a haptic** (`onSuccess`, `tapFeedback("light")` — `@sethu/core`), gated on the
SERVER-CONFIRMED value rather than the optimistic one, and only in the online direction — going
offline needs no confirmation a technician would notice missing. One of exactly three moments across
this app that earn a haptic; see `packages/core/src/native/haptics.ts`'s own comment.

### Location: ONLINE and FOREGROUNDED, not "a job is active"

See `useOnlineLocation.ts`'s own comment on `shouldTrackLocation` — this is the single most
important correction in this feature. The technician dispatch needs a fresh position for is the
**idle online** one, waiting with no job; gating on "a job is active" would leave `last_lat`/
`last_lng` stale for exactly that population and fail with no symptom at all.

- **Foreground only.** Background location was explicitly rejected: store-review justification on
  both platforms, battery cost, and continuously tracking a salaried employee through their shift.
- **Throttled to one write per 60 seconds** (`LOCATION_WRITE_THROTTLE_MS`). Dispatch ranks on
  approximate proximity (`ST_Distance` against a point, not a route) — a write per GPS tick is
  battery and database load for no ranking benefit. The throttle is enforced at the WRITE, via a
  ref timestamp, not by asking the OS for updates less often — `watchPosition` still fires at its
  own cadence; most ticks are simply dropped before they reach `postLocation`.
- **A failed write is swallowed.** There is nothing useful to surface to a technician mid-shift, and
  the next tick past the throttle window tries again.
- **Permission is requested the moment the technician goes online**, native only — unlike push,
  there is no separate explanation screen first: going online already says why, and a decline here
  only degrades the ranking signal, it never blocks anything (contrast
  `features/push/usePushPermission.ts`'s explanation-before-prompt rule, which exists because a
  declined push prompt is unrecoverable on iOS; a declined location prompt is not — Settings can
  always grant it later, and the next resume re-checks it).

### ON WEB: permission reports "denied" unconditionally

`useOnlineLocation` never touches `@capacitor/geolocation` when `currentPlatform() === "web"` —
`shouldTrackLocation`'s permission input simply stays `"denied"`. `usePushPermission`'s web
behaviour was revised after review to also block (it now reads the browser's real `Notification`
permission rather than assuming success — see `features/push/CLAUDE.md`), so the two features no
longer disagree on defaults; they disagree on **consequence**. Push blocks going online at all
(`resolveAvailabilityAction`'s `"requireNotifications"`), because a technician with no push channel
is invisible with no symptom. A missing location signal is never blocking here — going online works
identically on web, just without a location signal — because reporting anything but `"denied"`
would mean either faking a permission the browser never actually granted or re-prompting an open
dev/Storybook/preview tab for its real location, which drains attention for zero dispatch benefit (a
laptop's or CI runner's coordinates are not a technician's). This also keeps the whole feature inert
under Vitest's `node` environment with no DOM/geolocation shims required.

### Accessibility (Task 14)

`AvailabilitySwitch`'s hit area is now `size-11` (44px, the WCAG 2.5.5 / iOS HIG floor) around the
visually-smaller pill — padding grows the tappable area without changing how the control looks. A
second, visually-hidden `aria-live="polite"` span (separate from the `role="switch"`'s own
`aria-checked`/`aria-label`) speaks `availability.announceOnline`/`availability.announceOffline`
whenever `online` changes for ANY reason, not only a press the same screen-reader user made: `online`
can flip with no tap in the room — an optimistic toggle rolling back on failure, or `/me/profile`
refetching a change ops made while the app was backgrounded (see `pages/AuthenticatedLayout.tsx`'s
resume-refetch). A `role="switch"`'s `aria-checked` change is announced automatically only for the
press that caused it; this live region covers the other case. Both the switch's colour transition and
its knob's position transition also carry `motion-reduce:transition-none` now, matching
`OtpSheet`'s drag-dismiss treatment (Task 15).

## Boundaries

- **No sibling-feature imports, full stop.** Nothing in this folder imports `features/today/` or
  `features/push/` — `isPushBlocked` arrives as a plain `boolean` prop on `AvailabilitySwitch`, and
  `useOnlineLocation` takes `online` as a plain argument. This feature does not know or care which
  screen calls it or where those values came from.
- `pages/TodayPage.tsx` imports `AvailabilitySwitch` and `useAvailability` FROM here;
  `pages/AuthenticatedLayout.tsx` imports `useAvailability` and `useOnlineLocation` FROM here. Both
  are `pages/`, not a sibling feature — pages composing features is the standards-compliant shape
  (ENGINEERING-STANDARDS Part 1.2/3.2), not an exception that needs recording. See
  `pages/CLAUDE.md`, `features/today/CLAUDE.md`.
- `AvailabilitySwitch` stays props-only — Storybook drives every state from args, no transport.
- `resolveAvailabilityAction` and `shouldTrackLocation` are exported specifically so they are
  testable and reviewable independent of a running plugin or a rendered component — do not inline
  either back into an effect or a click handler.

## Dependencies

`@capacitor/geolocation` (new — `watchPosition`, `clearWatch`, `checkPermissions`,
`requestPermissions`), `@capacitor/app` (`resume`/`pause`, mirroring `usePushPermission`'s own
listener — read only in a code comment here, never imported), `@sethu/core` (`currentPlatform`,
`tapFeedback` — Task 15), `@sethu/api-client` (`myProfile`, `setAvailability`, `updateLocation`),
`@sethu/ui-web` (`cn`), `@sethu/i18n` (`provider` namespace, `availability.*` keys), `@tanstack/react-query`,
`../../lib/technicianStanding` (`TechnicianStanding` — promoted to the app layer because
`features/account/` needs the exact same union; this feature no longer declares its own
`ProviderStanding` alias, see that file's own comment).

## Impacted modules

`pages/TodayPage.tsx` (mounts the switch) and `pages/AuthenticatedLayout.tsx` (mounts
`useOnlineLocation`, so it survives navigation between today/job/account — see that file's own
comment and `today/CLAUDE.md`); `pages/AccountPage.tsx` (Task 11 — calls `useAvailability()` again
for `standing` alone, to show the "contact support" banner; TanStack Query dedupes the query key, so
this is not a third subscription to the same read); `apps/provider/src/lib/queryClient.ts` (new `MutationCache` +
`onMutationError` hook, so this feature's failed toggle gets a toast without owning one itself);
`apps/provider/src/lib/toast.ts` and `apps/provider/src/components/states/Toaster.tsx`
(new at the time — the app had no toast surface before this feature needed one for a failed write;
both later thinned down to app-local wrappers when the queue and renderer were promoted to
`@sethu/ui-web`, Task 17); `App.tsx`
(mounts `<Toaster />`, and its nested-route restructure — see `pages/CLAUDE.md`);
`apps/provider/package.json` (`@capacitor/geolocation` dependency); the `provider` i18n namespace's
new `availability.*` keys; `src/lib/technicianStanding.ts` (the app-layer `TechnicianStanding`
promotion this feature and `features/account/` both consume — replaces this feature's own
`ProviderStanding` and `features/account/`'s `AccountStanding`, which used to duplicate it).
