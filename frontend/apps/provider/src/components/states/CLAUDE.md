# apps/provider/src/components/states

Scope: Shared data-state UI used by 2+ features. Mirrors
`apps/customer/src/components/states/ErrorState.tsx`.

Purpose: One error surface for the whole app, so no screen ever renders `error.message` — which
holds the server's raw English `statusText` — in the middle of a trilingual screen.

Contents:

- `ErrorState.tsx` — renders an `ApiError` by `code`, via `../../lib/errorCopy`. Retry is offered
  only when `error.retryable`, so a technician never sees a Retry button on a failure retrying
  cannot fix.
- `QueryBoundary.tsx` — the four data states (loading/error/empty/data) implemented once. Mirrors
  `apps/customer/src/components/states/QueryBoundary.tsx`. Added alongside `features/today/`, the
  first feature in this app that needs the full boundary rather than a static placeholder; error is
  checked before empty, because a failed request has no rows either.
- `Toaster.tsx` — a thin wrapper over `@sethu/ui-web`'s promoted `<Toaster>` (Task 17). The queue,
  the three-toast cap, the auto-dismiss timer and the row rendering all live in the package now —
  this component supplies only what a package that must never import `@sethu/i18n` cannot: the
  translated `dismissLabel` and this app's own `bottomOffsetRem={1}` (apps/customer's is `5` — see
  `packages/ui-web/CLAUDE.md`). Added alongside `features/availability/`: a failed READ renders in
  place via `QueryBoundary`, but a failed WRITE (the availability switch, this app's first mutation)
  has no such home — the screen looks exactly as it did. Mounted once, in `App.tsx`, OUTSIDE
  `<Routes>`, so a toast survives the navigation a failed write can itself trigger. Mirrors
  `apps/customer/src/components/states/Toaster.tsx`.

Business logic: none — copy lookup lives in `../../lib/errorCopy.ts` and `../../lib/toast.ts`, not here.

Dependencies: `@sethu/{api-client,i18n,ui-web}`, `../../lib/errorCopy` (`ErrorState.tsx` only).

Boundaries: never render `ApiError.message` (`../../lib/toast.ts` never passes `queueToast` the raw
form either — it is translated through `errorCopyFor` + `@sethu/i18n`'s `translate()`, same as
`ErrorState`). Sign-in's rate-limited copy is NOT here — it is sign-in-specific and lives in
`features/auth/SignInBody.tsx` alongside the rest of the `provider:signIn.*` strings, so `ErrorState`
stays scoped to the cross-app `common` namespace.

Impacted modules: every feature that surfaces a failed request (`ErrorState`); every mutation in
this app (`Toaster.tsx`, fed by `lib/queryClient.ts`'s `MutationCache`); add here only once a second
feature needs its own state component (Part 3.2 promote-upward rule).
