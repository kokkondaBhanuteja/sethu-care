# apps/customer/src/lib

Scope: App-wide non-React glue — nothing feature-specific.

## Contents

- `env.ts` — `APP_BUILD`, the build stamp shown on the account screen.
- `errorCopy.ts` — the one map from an `ApiErrorCode` to a `common`-namespace translation key, so no
  screen ever renders `ApiError.message` (the server's raw English `statusText`).
- `toast.ts` — `showToast(code, tone?)`, this app's failed-WRITE surface. Resolves a code to
  translated text via `@sethu/i18n`'s non-hook `translate()`, then calls `@sethu/ui-web`'s
  `queueToast()`.
- `query/queryClient.ts` — `createQueryClient()`, this app's TanStack Query defaults.
- `signOut.ts` — `signOutAndUnregisterDevice()`, THE sign-out entry point for the whole app. It is
  the one deliberate exception to "no feature imports another feature's `.api.ts` through here": it
  composes `features/push/push.api.ts` (unregister the device token) and `@sethu/core`'s `useSession`
  (clear the session) in that order, because `DELETE /me/devices/{token}` needs a still-valid
  session token and must run BEFORE the session that authorizes it is cleared. `features/push` may
  not import `features/account` or vice versa (sibling-feature import), so this is the Part 3.2
  promotion: shared by 2 features → the app layer. Mirrors `apps/provider/src/lib/signOut.ts` — same
  ordering, same best-effort rationale — even though push is a hard requirement there and a
  convenience here: the ordering bug ("the next person to hold this handset gets the previous
  customer's notifications") is identical regardless.

  Unlike the provider app, this app has no app-local session store to avoid importing a second way
  — `@sethu/core`'s `useSession` is used directly everywhere here (`AccountScreen.tsx` included), so
  `signOut.ts` calls `useSession.getState().signOut()` straight from that package rather than through
  a feature-local wrapper.

  `main.tsx`'s `onUnauthorized` is deliberately **NOT** routed through this — it only calls
  `deleteToken()`, a narrower, pre-existing behaviour this change did not touch (see that file's own
  comment). `signOutAndUnregisterDevice()` is wired only at the explicit, user-initiated "Sign out"
  action (`features/account/AccountScreen.tsx`), which is the flow this feature's requirement
  ("unregister before clearing the session") is actually about.
- `signOut.test.ts` — pins the ORDER, not just that both calls happen: asserts
  `unregisterDeviceToken` fires before the session store's `signOut`, via both mocks' recorded call
  order, not merely that both were called. A test checking only "both were called" would still pass
  with the order reversed, which is exactly the bug this exists to catch. Also covers: no device
  token to unregister, and the unregister call failing (both still clear the session —
  best-effort).

## Test infrastructure (new)

This app had no test runner before the push feature. `vitest.config.ts` (root of the app, mirrors
`apps/provider/vitest.config.ts`) + `package.json`'s `test`/`test:watch` scripts +
`@testing-library/react`/`jsdom`/`vitest` devDependencies were added alongside
`features/push/`. Default environment is `node` (most tests here are pure functions/module wiring);
a test that renders a hook or component opts into `jsdom` per-file via a
`// @vitest-environment jsdom` comment, same convention `apps/provider`'s push tests use.

## Business logic

`signOut.ts`'s ordering above. Otherwise glue and lookup tables only.

## Dependencies

`@sethu/core` (`useSession`, `signOut.ts` only), `@sethu/api-client` (`ApiErrorCode`, `ApiError`,
`normalizeError`), `@sethu/i18n` (`translate`, `toast.ts` only), `@sethu/ui-web` (`queueToast`,
`ToastTone`, `toast.ts` only), `../features/push/push.api` (`signOut.ts` only).

## Boundaries

No feature imports another feature's `.api.ts` through here EXCEPT `signOut.ts`'s deliberate
composition above.

## Impacted modules

`features/account/AccountScreen.tsx` (`signOutAndUnregisterDevice`), every test file in this app
(new `vitest.config.ts`).
