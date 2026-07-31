# apps/provider/src/lib

Scope: App-wide non-React glue — nothing feature-specific.

Contents:

- `jobToken.ts` — `isValidJobToken`, the format check (`jt_` prefix) for the `/j/:token` break-glass
  route's credential (`PROVIDER_ROUTES.jobLink`). The token itself is never read here: `App.tsx`'s
  own `JobLinkRoute` gets it from react-router's `useParams()` (Task 13 — `JobScreen` no longer reads
  a route param itself) and passes it explicitly, as a `{ mode: "jobToken", token }` credential prop,
  into `features/job/JobScreen.tsx`, which threads it into `features/job/job.api.ts` — never through
  the global interceptor and never stored. See the file's own comment for why (nothing sniffs the
  path to choose a credential, anywhere in this app).
- `queryClient.ts` — `createProviderQueryClient()`, the app's TanStack Query defaults. Factored out
  of `main.tsx` so it has a name Storybook and tests can import without the boot sequence. Now also
  takes an optional `onMutationError` hook wired into a `MutationCache`, added alongside
  `features/availability/` (its switch is the first mutation in this app) — `main.tsx` passes
  `showToast` from `toast.ts` so every mutation failure in this app gets a toast without each feature
  owning one itself.
- `errorCopy.ts` — the one map from an `ApiErrorCode` to a `common`-namespace translation key, so no
  screen ever renders `ApiError.message` (the server's raw English `statusText`). Mirrors
  `apps/customer/src/lib/errorCopy.ts`. `toast.ts` reads from here too, now that a failed mutation
  needs the same code-keyed copy a failed read already had.
- `toast.ts` — `showToast(code, tone?)`. Added alongside `features/availability/`: a failed WRITE
  (the availability switch) has nowhere else to go, unlike a failed READ, which `QueryBoundary`
  already renders in place. Used to be a module-level zustand store, byte-for-byte identical to
  `apps/customer/src/lib/toast/toastStore.ts` — that duplication was promoted to `@sethu/ui-web`'s
  `queueToast()` (Task 17), leaving this file with exactly one job the package must not do itself:
  resolve `code` to translated text, via `@sethu/i18n`'s non-hook `translate()` (not
  `useTranslation()` — this runs from `queryClient.ts`'s `MutationCache.onError`, built at module
  scope, which cannot call a hook), before calling `queueToast({ title, tone })`.
- `signOut.ts` — `signOutAndUnregisterDevice()`, THE sign-out entry point for the whole app. It is
  the one deliberate exception to "no feature imports another feature's `.api.ts` through here": it
  composes `features/push/push.api.ts` (unregister the device token) and
  `features/auth/session.store.ts` (clear the session) in that order, because `DELETE
  /me/devices/{token}` needs a still-valid session token and must run BEFORE the session that
  authorizes it is cleared. Neither feature may import the other directly (sibling-feature import),
  so this is the Part 3.2 promotion: shared by 2 features → the app layer. `main.tsx`'s
  `onUnauthorized` calls this instead of `useSession.getState().signOut()` directly, and so does
  Task 11's `pages/AccountPage.tsx` — see `features/account/CLAUDE.md`.
- `env.ts` — `APP_BUILD`, the build stamp `pages/AccountPage.tsx` shows at the bottom of the account
  screen. Mirrors `apps/customer/src/lib/env.ts` exactly: `__APP_VERSION__` comes from
  `vite.config.ts`'s `define` (package.json's version at build time, not a `VITE_` variable, so a
  release cannot ship mislabelled because someone forgot to set one) and is declared in
  `../vite-env.d.ts`; `.storybook/main.ts` defines the same constant a second time, since Storybook
  does not inherit `vite.config.ts`'s `define`.
- `signOut.test.ts` — pins the ORDER, not just that both calls happen: asserts
  `unregisterDeviceToken` fires before the session store's `signOut`, via both mocks' recorded call
  order (`vi.hoisted`'s shared log), not merely that both were called. A test checking only "both
  were called" would still pass with the order reversed, which is exactly the bug this exists to
  catch — reversing it means the next technician to hold this handset receives the previous one's
  job notifications. Also covers: no device token to unregister, and the unregister call failing
  (both still clear the session — best-effort).
- `useIsOnline.ts` — `useIsOnline()`, `navigator.onLine` via `useSyncExternalStore`. Mirrors
  `apps/admin/src/features/auth/useIsOnline.ts` exactly (Task 14, the a11y/polish pass). Consumed
  today only by `features/auth/SignInScreen.tsx` — sign-in is the one screen with no query or
  mutation already in flight to fail informatively, unlike every other screen, which already
  degrades through `errorCopy.ts`'s `network`/`timeout` entries (reads) or the app-wide
  `MutationCache` toast (writes). Promote out of `lib/` if a second screen needs it.
- `technicianStanding.ts` — `TechnicianStanding`, the technician's admin standing
  (`ACTIVE`/`SUSPENDED`/`BLOCKED`, mirrors `GET /me/profile`'s `standing` field). A second Part 3.2
  promotion alongside `signOut.ts`, same shape: `features/availability/` and `features/account/`
  both need the exact same 3-value union and neither may import the other's types (sibling-feature
  imports are forbidden), so they used to duplicate it (`ProviderStanding`, `AccountStanding`)
  rather than share it. See the file's own comment for why it is NOT promoted further, to
  `@sethu/domain` — no other app has a technician-standing concept.

Business logic: `signOut.ts`'s ordering above. Otherwise glue and lookup tables only.

Dependencies: `@sethu/api-client` (`ApiErrorCode`, `ApiError`, `normalizeError`), `@sethu/i18n`
(`translate`, `toast.ts` only), `@sethu/ui-web` (`queueToast`, `ToastTone`, `toast.ts` only),
`@tanstack/react-query` (`MutationCache`), `../features/push/push.api`,
`../features/auth/session.store` (both `signOut.ts` only).

Boundaries: no feature imports another feature's `.api.ts` through here EXCEPT `signOut.ts`'s
deliberate composition above — this folder otherwise holds only things genuinely shared across 2+
features (Part 3.2), `technicianStanding.ts`'s type included. The session store's DATA is NOT here:
it lives in `features/auth/session.store.ts` because only that feature writes to it, even though
`main.tsx` reads it at the module level for `configureApiClient` and `signOut.ts` calls its
`signOut` action. `toast.ts` passes an error CODE to `queueToast`, never the raw message — the same
rule `errorCopy.ts` states; the QUEUE itself (the zustand store, the three-toast cap, the auto-dismiss
timer) no longer lives in this app at all — see `@sethu/ui-web`'s `toastQueue.ts`.

Impacted modules: `main.tsx` (`queryClient.ts`'s `onMutationError` hook, `signOut.ts`'s
`onUnauthorized` wiring), every screen that renders a failed request (`errorCopy.ts`), every mutation
in this app (`toast.ts`, via `queryClient.ts`'s `MutationCache`), `App.tsx` (mounts
`../components/states/Toaster.tsx`), `pages/AccountPage.tsx` (`signOut.ts`, `env.ts`'s `APP_BUILD`),
`features/availability/` and `features/account/` (both now import `standing`'s type from
`technicianStanding.ts` instead of declaring their own duplicate union).
