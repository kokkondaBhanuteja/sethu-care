# packages/core/src/native

Scope: The native-platform behaviours a Capacitor app needs but a plain web app does not — the
Android hardware back button, haptics, the status bar, and boot-time keyboard configuration. Not
session/preferences (`../session/`, `../preferences/`) and not the platform stamp itself (`../platform.ts`,
which this folder's every file imports rather than duplicates).

Purpose: give `apps/provider` and `apps/customer` one place for "does this feel like a real iOS/Android
app" behaviour, so neither app re-derives the same Capacitor plugin wiring — and so the decision of
WHICH platform gets WHICH behaviour (Android-only back button, native-only haptics/status-bar/keyboard)
is made once instead of per call site.

## Contents

| File                 | Responsibility                                                                                     |
| --------------------- | --------------------------------------------------------------------------------------------------- |
| `useBackButton.ts`    | `createBackHandlerStack` (pure, tested), the shared stack instance, `useBackButton` (join it for as long as a component is mounted), `registerAndroidBackButton` (wires the stack to the real hardware event — call once, at boot). |
| `useBackButton.test.ts` | The four stack behaviours the brief called out — LIFO order, fall-through on decline, removal not disturbing others, empty-stack fall-through. |
| `haptics.ts`          | `tapFeedback(kind)` — exactly the three moments across the apps that earn one; see that file's own comment before adding a fourth. |
| `statusBar.ts`        | `syncStatusBar(theme)` and `useStatusBarSync(theme)` — tints the native status bar to match the app bar, re-applied on resume because the OS resets it. |
| `keyboard.ts`         | `configureNativeKeyboard()` — the runtime half of the OTP/phone-field keyboard-covering fix; the declarative half is each app's own `capacitor.config.ts` (`resize: "native"`). |

## Business logic

- **The back-button stack is LIFO because that is the order a user perceives.** A sheet opened over a
  screen must consume the press before the screen under it does. See `useBackButton.ts`'s own
  comment and its test file for the four cases this guarantees.
- **An unhandled press falls through to the OS**, never gets swallowed. `registerAndroidBackButton`
  calls `App.exitApp()` itself when the stack reports `false`, because registering ANY listener for
  Capacitor's `backButton` event takes over the OS's entire default handling — doing nothing at that
  point would strand a user on the root screen with a back button that no longer works.
- **Every function here checks `currentPlatform()` and no-ops on the wrong one** — `registerAndroidBackButton`
  on anything but `"android"`, `tapFeedback`/`syncStatusBar`/`configureNativeKeyboard` on `"web"`
  (`configureNativeKeyboard` also skips `"ios"`, since the accessory bar it hides is an Android-only
  WebView concept). None of them throw for being called on the wrong platform — a native behaviour
  that is simply unavailable must never be what stops an app from working.
- **Every native call is wrapped and best-effort.** A missing or unsupported plugin bridge (an older
  WebView, a misconfigured native project) must never break the flow that happened to trigger it —
  signing in, going online, completing a job. These are enhancements, not preconditions.
- **`syncStatusBar`'s Android tint comes from `@sethu/tokens`**, never a hardcoded hex — the same
  values `AppBar` renders with, so the two cannot independently drift.

## Boundaries

- No React state in `haptics.ts`/`keyboard.ts` — both are plain async functions, called once at boot
  (or from a mutation's `onSuccess`), not hooks. `statusBar.ts` has one hook (`useStatusBarSync`)
  because re-applying on resume needs a listener with a lifecycle; `useBackButton.ts` has one for the
  same reason (a screen/sheet joins and leaves the stack with its own mount/unmount).
- `registerAndroidBackButton`/`configureNativeKeyboard` are plain function calls, not hooks — they are
  called exactly once, in each app's `main.tsx`, alongside `stampPlatform()`. Wrapping either in a
  hook would invite calling it per-route, which for the back button specifically would mean detaching
  and reattaching the ONE listener that is supposed to outlive every navigation.
- This folder never imports `@sethu/i18n` (matches `@sethu/core`'s own boundary — it has no text of
  its own to localize) and never imports an app.

## Dependencies

`@capacitor/app` (`backButton`, `exitApp`, `resume` — already a dependency of this package, added for
the push-notification resume listener), `@capacitor/haptics`, `@capacitor/status-bar`,
`@capacitor/keyboard` (new — see `../../CLAUDE.md`'s note on why adding these here is safe), `@sethu/tokens`
(`webColor`, for the status-bar tint), `../platform` (`currentPlatform`), `react` (the two hooks).

## Impacted modules

`apps/provider/src/main.tsx` and `apps/customer/src/main.tsx` (`registerAndroidBackButton`,
`configureNativeKeyboard`, both called once at boot); `apps/admin/src/main.tsx`
(`registerAndroidBackButton` only — the admin console has no OTP/phone field low enough on screen to
need the keyboard fix, and no haptic moment of its own); each app's `App.tsx` (`useStatusBarSync`, the
one hook mounted at the app root rather than boot, since it needs a component lifecycle to hang its
resume listener on); `apps/provider/src/features/job/OtpSheet.tsx` (`useBackButton`, to close the
sheet on a back press instead of exiting the app); `apps/provider/src/features/auth/SignInScreen.tsx`,
`features/availability/useAvailability.ts`, `features/job/useJob.ts` (`tapFeedback`, the three moments
— see `haptics.ts`'s own comment for exactly which and why no others).
