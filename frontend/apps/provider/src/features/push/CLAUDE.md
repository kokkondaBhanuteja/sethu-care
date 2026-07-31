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
| `usePushPermission.ts`               | `PushPermissionStatus`, `isBlockingPermission` (pure), and the hook: `{status, request, isBlocking}`. Also owns the `resume` listener, since that is what keeps `status` current. |
| `usePushNotificationListeners.ts`    | The app-LIFETIME native wiring — `registration` (POSTs the token) and `pushNotificationActionPerformed` (navigates to the tapped job). Mounted once, in `App.tsx`, never per-route. |
| `push.api.ts`                        | The only data boundary: `registerDeviceToken`, `unregisterDeviceToken`, and `getLastKnownDeviceToken` (the module-level cache `src/lib/signOut.ts` reads at sign-out). |
| `push.settings.ts`                   | `openAppSettings` — the deep link to this app's OS Settings page, the only remaining action once denied. |
| `PushRequiredBody.tsx` + `.stories.tsx` | Props-only screen body: explains notifications before the prompt, switches to "Open Settings" once denied. |
| `PushRequiredScreen.tsx`             | Data-owning: wires `usePushPermission`/`openAppSettings` into the Body, inside `MobileShell`. |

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
- **Registration is keyed on the TOKEN server-side and idempotent.** `usePushNotificationListeners`
  re-POSTs on every `registration` event without checking whether this is the first one — tokens
  rotate, and re-registering a still-valid token is a no-op on the backend.
- **`data.booking_id` is the tap-to-open contract**, verified against
  `backend/internal/push/fcm.go`'s `FCMSender.Send` — the FCM `data` block carries exactly that key.
  `notification.data` arrives typed `any` off the native bridge; `readBookingId` in
  `usePushNotificationListeners.ts` narrows it before it ever reaches a route.
- **NEVER log a device token.** It is a bearer credential for a device — anyone who reads it can
  address a push notification at this technician's handset. `push.api.ts`'s functions take it as a
  plain argument and never print it.

## ON WEB: `usePushPermission` reports `"granted"` unconditionally

There is no OS push permission to ask for on the web build, and no native delivery channel at all —
`PushNotifications.checkPermissions()` has nothing real to answer. Reporting "denied" or "prompt"
would block the web build behind a permission it can **never** satisfy, making local dev, Storybook
and any web-hosted preview permanently stuck on `PushRequiredScreen`. A declined prompt is only a
real event on the native builds this hook can actually observe, so those are the only ones it will
ever block. `usePushNotificationListeners` mirrors this: both native events it listens for simply
never fire on the web platform's plugin implementation, so it is inert there by construction, not by
an explicit web branch.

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
exported as its own pure function rather than inlined.
