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

Business logic: none — copy lookup lives in `lib/errorCopy.ts`, not here.

Dependencies: `@sethu/{api-client,i18n,ui-web}`, `../../lib/errorCopy`.

Boundaries: never render `ApiError.message`. Sign-in's rate-limited copy is NOT here — it is
sign-in-specific and lives in `features/auth/SignInBody.tsx` alongside the rest of the
`provider:signIn.*` strings, so this component stays scoped to the cross-app `common` namespace.

Impacted modules: every feature that surfaces a failed request; add here only once a second feature
needs its own state component (Part 3.2 promote-upward rule).
