# apps/provider/src/features/push

Scope: Whether this technician can receive a job at all, and the plumbing that keeps a device token
current with the backend. Not the account screen (Task 11), not the availability switch (Task 10) —
this feature only answers "is push working", and hands that answer to whoever needs it.

Purpose: the backend now sends job assignments **only by push** — the per-job SMS was retired. A
technician who declined the OS notification prompt is invisible to dispatch with no symptom: they sit
online all day wondering why the phone is quiet. This feature makes that state impossible to sit in
silently — it explains what notifications are for before the OS prompt, blocks the rest of the app
until permission is resolved, and re-checks whenever it might have changed.

## Contents

| File                                | Responsibility                                                              |
| ------------------------------------ | ----------------------------------------------------------------------------- |
| `usePushPermission.ts`               | `PushPermissionStatus` (now four values — see "loading" below), `isBlockingPermission` (pure, tested), `DEV_PUSH_BYPASS`, a module-level zustand store (`usePushPermissionStore`, not exported) holding the ONE shared `status`, and the hook: `{status, request, isBlocking}`. Owns the resume (native) / focus (web) re-check listeners. |
| `usePushPermission.test.ts`          | `isBlockingPermission`'s branches. |
| `usePushPermission.registration.test.tsx` | Drives the real Capacitor mocks (not a mocked hook) to prove `PushNotifications.register()` fires on a launch where permission is ALREADY granted, not only inside `request()`'s own grant transition. |
| `usePushNotificationListeners.ts`    | The app-LIFETIME native wiring — `registration` (POSTs the token) and `pushNotificationActionPerformed` (navigates to the tapped job), plus `readBookingId` (exported, tested). Mounted once, in `App.tsx`, never per-route. |
| `usePushNotificationListeners.test.ts` | `readBookingId`'s narrowing — a malformed payload must fail closed, never navigate. |
| `push.api.ts`                        | The only data boundary: `registerDeviceToken`, `unregisterDeviceToken`, and `getLastKnownDeviceToken` (the module-level cache `src/lib/signOut.ts` reads at sign-out). |
| `push.settings.ts`                   | `openAppSettings` — the deep link to this app's OS Settings page, the only remaining action once denied. |
| `PushRequiredBody.tsx` + `.stories.tsx` | Props-only screen body: explains notifications before the prompt, switches to "Open Settings" once denied — or, on web (`isWeb`), to instructional text with no button at all (Task 15). |
| `PushRequiredScreen.tsx`             | Data-owning: wires `usePushPermission`/`openAppSettings` into the Body, inside `MobileShell`; also passes `isWeb={currentPlatform() === "web"}` (Task 15). |

## Business logic

- **Anything short of `"granted"` blocks** (`isBlockingPermission`). "Never asked" and "denied" are
  both invisible-to-dispatch states, so both block — there is no softer "maybe later" state to sit in.
- **The explanation always comes before the OS prompt.** `PushRequiredScreen` never calls `request()`
  on mount; a technician taps "Enable notifications" having already read why, because a prompt with
  no context is the one people decline — and on iOS, a declined prompt **cannot be shown again
  in-app**. That is also why `request()` is a no-op once `status` is already `"denied"`: there is no
  second OS prompt to ask for, only Settings.
- **Once denied, the only remaining action is `openAppSettings`.** It is not part of
  `usePushPermission`'s contract (Task 10 only needs `isBlocking`) — `PushRequiredScreen` calls it
  directly, choosing between it and `request()` based on `status`.
- **ON WEB, DENIED HAS NO BUTTON AT ALL (Task 15).** `openAppSettings` is a documented no-op on web
  (no cross-browser deep link to a site's permission panel exists — see that function's own
  comment), and since web now BLOCKS on push permission the same as native, this screen is where
  every web technician who has denied notifications lands. `PushRequiredScreen` passes
  `isWeb={currentPlatform() === "web"}` down; `PushRequiredBody` omits the `action` slot entirely
  when `isDenied && isWeb` and shows `pushRequired.deniedExplainerWeb` instead of
  `pushRequired.deniedExplainer` — a button that visibly does nothing on a mandatory, unskippable
  screen is worse than no button, since it invites repeated taps and erodes trust in every other
  control.
- **Registration is keyed on the TOKEN server-side and idempotent.** `usePushNotificationListeners`
  re-POSTs on every `registration` event without checking whether this is the first one — tokens
  rotate, and re-registering a still-valid token is a no-op on the backend.
- **`PushNotifications.register()` is called on EVERY resolution that lands on `"granted"`** — inside
  the shared store's `refresh()`, not only inside `request()`'s own grant transition. Before this fix
  it was called ONLY from `request()`, so a technician who already had OS-level permission (every
  relaunch after the first grant, and always the case right after signing back in following a
  sign-out) never triggered a fresh registration: no device row is recreated after
  `DELETE /me/devices/{token}` runs at sign-out, an iOS token rotation is never re-POSTed (FCM returns
  UNREGISTERED and `internal/push/push.go` deletes the row, with no recovery), and `push.api.ts`'s
  module-level `lastKnownDeviceToken` — reset to `null` on every fresh launch — never gets
  repopulated, so a later sign-out silently unregisters nothing (a handset handover leaves the
  previous technician's row live, and THEIR job notifications land on the next person's phone). Safe
  to call unconditionally: registration is idempotent server-side, so calling it on every launch
  (and every resume/focus recheck) is cheap, not wasteful.
- **`data.booking_id` is the tap-to-open contract**, verified against
  `backend/internal/push/fcm.go`'s `FCMSender.Send` — the FCM `data` block carries exactly that key.
  `notification.data` arrives typed `any` off the native bridge; `readBookingId` in
  `usePushNotificationListeners.ts` narrows it before it ever reaches a route.
- **NEVER log a device token.** It is a bearer credential for a device — anyone who reads it can
  address a push notification at this technician's handset. `push.api.ts`'s functions take it as a
  plain argument and never print it.

## ON WEB: `usePushPermission` BLOCKS — REVISED after review, read this before assuming otherwise

This hook's first version reported `"granted"` unconditionally on web (never blocking), reasoned as
"there is no native delivery channel to gate against, so don't gate at all." Review overturned that:
`@capacitor/push-notifications` v7 ships **no web implementation** — no service worker, no VAPID
keys, no web-push branch anywhere in this repo — so a web technician genuinely cannot receive a job
by push, full stop. Reporting "granted" did not sidestep an unsatisfiable requirement; it silently
reintroduced the exact "online all day, invisible to dispatch, no symptom" failure this whole gate
exists to prevent. Web is not dev-only here either — `apps/provider/CLAUDE.md`'s DEPLOYMENT RISK
section plans for a technician re-opening `/account` from a home-screen bookmark in a mobile
browser, and `public/_redirects` exists to serve this SPA in production.

The corrected behaviour: web's `status` comes from the REAL browser `Notification` permission
(`readWebPermissionStatus`, mirroring `apps/admin/src/features/settings/useNotificationPermission
.ts`'s `readBrowserPermission` — a missing `Notification` API, or an unasked `"default"`, both
block, same as native's "never asked"; only a real `"granted"` does not). `request()` calls the
browser's own `Notification.requestPermission()` on web, the same way it calls
`PushNotifications.requestPermissions()` natively. There is no equivalent to native's `resume` on
web, so `window`'s own `focus` event is the re-check trigger instead — the same signal the admin
hook already uses for this.

**`DEV_PUSH_BYPASS`** (`usePushPermission.ts`, top of file) is the one escape hatch this review
asked for: an explicit, `import.meta.env.DEV`-gated (so it is compile-time-eliminated from every
production bundle) AND `VITE_PUSH_DEV_BYPASS=true`-gated (so it is never on by default, even in
`pnpm dev`) override that reports `"granted"` unconditionally. Storybook does not need it —
`PushRequiredBody`'s stories drive `status` directly as a prop and never call this hook — but a
developer running the real app locally against unrelated screens does, since the real web-blocking
behaviour above would otherwise wedge every `RequirePushPermission`-gated route behind a browser
permission prompt.

`usePushNotificationListeners` is unaffected by any of this: both native events it listens for
simply never fire on the web platform's plugin implementation, so it stays inert there by
construction, not by an explicit web branch — there is nothing to POST a token for or navigate on a
tap of, on web, regardless of `status`.

## `"loading"` and the shared store — CRITICAL FIX, read before touching `usePushPermission.ts`

`status` used to be a plain per-hook-instance `useState`, seeded on native to `"prompt"` because
there was no fourth state to seed it to while `PushNotifications.checkPermissions()`'s async result
was still in flight. `RequirePushPermission` (routes) read that seeded, not-yet-real value on its
FIRST render and redirected to `notificationsRequired` before the real check ever resolved — a
technician who had genuinely granted permission was bounced there on every relaunch, and
`PushRequiredScreen`, mounted in response, held its OWN independent hook instance that resolved
correctly to `"granted"` but had nothing wired to navigate anywhere. The guard was one-way: nothing
ever brought that technician back.

The fix has two parts:

1. **A fourth status, `"loading"`**, native's honest starting value (web's check is synchronous, so
   web never sees it). `isBlockingPermission("loading")` is still `true` (a technician whose real
   status is not yet known must not be treated as reachable — this is what Task 10's availability
   switch and `TodayPage`'s `isPushBlocked` still want), but `RequirePushPermission` checks
   `status === "loading"` BEFORE checking `isBlocking`, and renders nothing (waits) rather than
   redirecting — mirrors `RequireSession`'s own `"loading"` handling exactly.
2. **One shared module-level zustand store**, not a `useState` per hook instance. Every mounted
   `usePushPermission()` call reads and writes the SAME `status`, so `RequirePushPermission` (which
   stays mounted while waiting, per point 1) observes the real answer the moment ANY instance's
   `checkPermissions()` resolves — there is no second, disagreeing copy left for a screen to be
   stranded behind.

`PushRequiredScreen` ALSO navigates back to `PROVIDER_ROUTES.today` itself once `status === "granted"`
(a `useEffect` keyed on `status`) — belt-and-braces for the case where a technician grants permission
FROM that exact screen (tapping "Enable", or resolving it in OS Settings and returning to the app):
that route is deliberately NOT wrapped in `RequirePushPermission` (see `routes/CLAUDE.md`), so nothing
else in the tree will ever navigate a technician away from it once they grant.

**A REJECTED `checkPermissions()` must fall back to `"prompt"`, never hang at `"loading"` — a latent
bug found in re-review of the fix above.** Nothing originally caught a rejection, so `status` stayed
`"loading"` forever and the guard (which correctly waits on `"loading"`) waited forever too — a
permanent blank screen with no affordance, WORSE than the pre-CRITICAL-1 bug: that one at least
landed on the push-required screen, which has a button. This is not hypothetical: the push plugin is
present but this app's Firebase config files (`GoogleService-Info.plist`/`google-services.json`)
have not been supplied yet, and an unconfigured push plugin is exactly the shape that rejects rather
than resolves. `refresh()` now wraps `checkPermissions()` in try/catch and falls back to `"prompt"`
on rejection — the honest state ("we cannot confirm you have permission"), which routes to the
push-required screen and leaves an action to take. Logs the error (never a device token — a
rejected permission check does not carry one). See
`routes/RequirePushPermission.rejected-check.test.tsx`.

## Why the listener split (two hook files, not one)

`usePushPermission` is read from `RequirePushPermission` (routes) and `PushRequiredScreen` — both
mount/unmount on navigation, remounting the hook is cheap (a `checkPermissions()` call and a
`resume` listener). `usePushNotificationListeners` owns `registration` and
`pushNotificationActionPerformed`, which must NOT attach/detach per navigation: a job notification
tapped in the gap between one route's cleanup and the next mount would silently do nothing. It is
mounted exactly once, unconditionally, in `App.tsx` — the same place session hydration lives, for the
same reason (an app-lifetime concern, not a per-screen one).

## Dependencies

`@capacitor/push-notifications`, `@capacitor/app` (native listeners + `getInfo()` for the Android
Settings intent), `@sethu/core` (`currentPlatform`), `@sethu/api-client` (`registerDevice`,
`unregisterDevice`), `@sethu/ui-web` (`EmptyState`, `IconChip`, `Button`, `AppBar`, `MobileShell`),
`@sethu/i18n` (`provider` namespace, `pushRequired.*` keys), `lucide-react` (`Bell`, `BellOff`),
react-router (`useNavigate`, for the tap-to-open listener).

## Boundaries

- No sibling-feature imports. Sign-out needs both this feature's device-token state and
  `features/auth/session.store.ts` — that composition lives in `src/lib/signOut.ts`, not in either
  feature (ENGINEERING-STANDARDS Part 3.2: shared by 2 features → promote to the app layer).
- `PushRequiredBody` stays props-only — no `usePushPermission` call inside it, so Storybook can drive
  every status without a device.
- `usePushPermission`'s returned shape (`{status, request, isBlocking}`) is a contract Task 10's
  availability switch consumes directly — do not rename or narrow it without checking that
  consumer too.

## Impacted modules

`App.tsx`'s route table (`RequirePushPermission` gates `today`/`jobPattern`/`account`;
`notificationsRequired` itself is deliberately NOT gated by it); `src/lib/signOut.ts` (reads
`getLastKnownDeviceToken`); `main.tsx`'s `onUnauthorized`; the `provider` i18n namespace's new
`pushRequired.*` keys; Task 10's availability switch, which is the reason `isBlockingPermission` is
exported as its own pure function rather than inlined; `routes/RequirePushPermission.tsx` (now reads
`status` as well as `isBlocking`, to wait on `"loading"` — see `routes/CLAUDE.md`).
