# apps/customer/src/features/push

Scope: Whether this customer's device can be reached by push, and the plumbing that keeps a device
token current with the backend. NOT a gate — see "THE CRITICAL DIFFERENCE" below before touching
anything here.

Purpose: a customer already has two channels that work with no setup — the live-booking screen and
SMS. Push is a THIRD, better one when it is available: a lock-screen banner instead of either polling
a screen or reading a text. This feature registers the device when granted, and offers to ask at one
deliberate moment; it never requires anything.

## THE CRITICAL DIFFERENCE FROM apps/provider/src/features/push — read this before copying that design

For a technician, push is the ONLY channel a job assignment arrives on, so that feature's
`usePushPermission` **blocks** the entire app (`PushRequiredScreen`, a route guard) until permission
is granted. **None of that applies here.** A customer books, watches the live-booking screen, and
gets SMS regardless of what they decide about notifications. So:

- **No blocking screen, no route guard.** `usePushPermission` here has no `isBlocking` and nothing in
  `App.tsx`'s route table gates on push status.
- **No `DEV_PUSH_BYPASS`.** That escape hatch exists in the provider app to unwedge a hard gate
  during local dev — there is no gate here to unwedge.
- **Permission is asked at ONE deliberate moment, not at first launch.** `PushOptInPrompt` renders on
  the live-booking screen (`features/live/LiveBookingScreen.tsx`, wired from `App.tsx`) — the first
  moment a customer is actually looking at something that updates, so "we can tell you without you
  watching this" is a benefit they can feel rather than an abstract ask before they have any booking
  at all. See that component's own doc comment.
- **"No" is accepted forever, gracefully.** Once `status` is "denied" (or the customer taps "Not
  now"), the nudge stops appearing; there is no repeated in-app pestering and no attempt to redirect
  to Settings the way the provider app's blocking screen does — a soft feature that keeps asking
  stops feeling soft.

## Contents

| File                                       | Responsibility                                                                 |
| ------------------------------------------- | ------------------------------------------------------------------------------- |
| `usePushPermission.ts`                      | `PushPermissionStatus` (`"unavailable" \| "loading" \| "granted" \| "denied" \| "prompt"`), a module-level zustand store, and the hook: `{status, request}`. Owns the resume (native) re-check. |
| `usePushPermission.web.test.tsx`            | Web always reports `"unavailable"` and never calls a native/browser permission API. |
| `usePushPermission.native.test.tsx`         | The native state machine: granted (+ registers), denied, a rejected check falls back to `"prompt"`, `request()` no-ops once denied, a fresh grant registers. |
| `usePushNotificationListeners.ts`           | The app-LIFETIME native wiring — `registration` (POSTs the token) and `pushNotificationActionPerformed` (navigates to the tapped booking), plus `readBookingId` (exported, tested). Mounted once, in `App.tsx`. |
| `usePushNotificationListeners.test.ts`      | `readBookingId`'s narrowing — a malformed payload must fail closed, never navigate. |
| `push.api.ts`                               | The only data boundary: `registerDeviceToken`, `unregisterDeviceToken`, `getLastKnownDeviceToken` (the module-level cache `src/lib/signOut.ts` reads at sign-out). |
| `PushOptInBanner.tsx` + `.stories.tsx`      | Props-only: the dismissible nudge itself. No "denied" variant — see the component's own comment. |
| `PushOptInPrompt.tsx`                       | Data-owning: wires `usePushPermission` into the Body, decides whether to render at all, owns the local (non-persisted) "Not now" dismissal. |

## Business logic

- **`"unavailable"` is a status native never reports.** `@capacitor/push-notifications` v7 ships no
  web implementation (no service worker, no VAPID keys) — a browser tab cannot receive a push from
  this app no matter what the DOM `Notification` permission says. Rather than ask the browser's own
  permission (as `apps/provider`'s hook does, because a technician's hook must answer "can they be
  reached" even on web), this hook reports `"unavailable"` on web and never asks — offering a
  permission that can never actually deliver anything would be worse than offering nothing.
  `PushOptInPrompt` renders nothing on web as a direct consequence, with no separate web branch to
  maintain.
- **Registration is keyed on the TOKEN server-side and idempotent** (same backend registry the
  technician app uses — `backend/internal/push` keys on the caller's user id, not a role). Re-POSTing
  on every `registration` event, and on every permission check that resolves to `"granted"` (not only
  inside `request()`'s own grant transition), is safe and cheap — see `usePushPermission.ts`'s
  `refresh()` comment.
- **`data.booking_id` is the tap-to-open contract**, verified against
  `backend/internal/push/fcm.go`'s `FCMSender.Send` — same FCM `data` block the technician app reads,
  just opened at a different route (`ROUTES.booking(id)` here vs `PROVIDER_ROUTES.job(id)` there).
- **NEVER log a device token.** It is a bearer credential for a device — `push.api.ts`'s functions
  take it as a plain argument and never print it.

## Channel selection is a BACKEND decision, not a frontend one

This feature only ever REGISTERS a device; it does not decide whether a given booking event arrives
by push or by SMS. That rule lives in `backend/internal/notifications`' `Notify` (push when the
customer has a device that accepts it, SMS otherwise — never both) precisely so the frontend cannot
get out of sync with it. A customer who has never opened this app at all still gets every SMS they
always did; registering a device only ever ADDS a channel, never removes the SMS floor.

## Why `push.api.ts` and `usePushNotificationListeners.ts`/`readBookingId` are duplicated, not shared

`apps/provider/src/features/push/push.api.ts` is functionally identical (same two generated-client
calls, same module-level token cache, same doc comments). It was NOT promoted to `@sethu/core`:
doing so would add a NEW dependency edge (`@sethu/core` → `@sethu/api-client`) that package does not
have today, for a ~30-line module with exactly two consumers. `@sethu/core`'s own CLAUDE.md is
explicit about keeping its dependency list short and deliberate; a two-line HTTP wrapper is not
enough reason to widen it. If a third app (admin) ever needs device registration, that is the moment
to promote — a dedicated `@sethu/push` package, not a new dependency of `@sethu/core`, since the
native listener wiring below would want to move with it.

`usePushNotificationListeners.ts` (and its `readBookingId` helper) is the same shape as the
provider's — attach `registration`/`pushNotificationActionPerformed`, narrow the payload — but the
ONE thing that differs (where a tapped notification navigates to) is a route, and `@sethu/core` must
not gain a `react-router` dependency or app-specific route vocabulary to parameterize that away.
Five lines of pure parsing (`readBookingId`) plus ~40 lines of listener wiring, duplicated once, was
judged cheaper and safer than adding a callback-parameterized hook to a shared package for two
call sites — see `@sethu/core`'s own boundary notes.

`usePushPermission.ts` is NOT shared at all, deliberately: the technician's version encodes a hard
gate (`isBlocking`, `DEV_PUSH_BYPASS`, web asks the real browser permission because SOMETHING must
answer "can they be reached"); this one encodes a soft nudge with a `"unavailable"` web status that
never asks. Forcing one hook to serve both would mean threading gate-specific concepts through a
shared abstraction for two callers with genuinely different policies, not just different copy.

## Dependencies

`@capacitor/push-notifications`, `@capacitor/app` (resume re-check), `@sethu/core`
(`currentPlatform`), `@sethu/api-client` (`registerDevice`, `unregisterDevice`), `@sethu/ui-web`
(`Button`), `@sethu/i18n` (`live` namespace, `pushOptIn.*` keys), `lucide-react` (`Bell`),
react-router (`useNavigate`, the tap-to-open listener only), zustand (the permission store only).

## Boundaries

- No sibling-feature imports. `App.tsx` is the one place that imports both this feature and
  `features/live/` to wire `PushOptInPrompt` into `LiveBookingScreen`'s new `notificationsBanner`
  slot — the same composition-at-the-root shape `features/account/AccountScreen.tsx`'s call into
  `src/lib/signOut.ts` uses for sign-out.
- `PushOptInBanner` stays props-only — no `usePushPermission` call inside it, so Storybook can drive
  it without a device.
- Never log a device token.

## Impacted modules

`App.tsx` (mounts `usePushNotificationListeners()` once, passes `<PushOptInPrompt />` into
`LiveBookingScreen`'s `notificationsBanner` slot); `features/live/LiveBookingScreen.tsx` and
`LiveBookingBody.tsx` (the new optional `notificationsBanner` slot, suppressed once the booking has
nothing left to do); `src/lib/signOut.ts` (reads `getLastKnownDeviceToken`,
calls `unregisterDeviceToken` before clearing the session); the `live` i18n namespace's new
`pushOptIn.*` keys (English placeholders in hi/te, under the same recorded Part 15 exception the rest
of that namespace already carries).
