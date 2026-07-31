# apps/provider/src/lib

Scope: App-wide non-React glue — nothing feature-specific.

Contents:

- `jobToken.ts` — the slice-1 credential, read from the URL and never stored. Now serves ONLY the
  `/j/:token` break-glass route (`PROVIDER_ROUTES.jobLink`); nothing sniffs the path to choose a
  credential anymore (see its own file comment for why that mattered).
- `queryClient.ts` — `createProviderQueryClient()`, the app's TanStack Query defaults. Factored out
  of `main.tsx` so it has a name Storybook and tests can import without the boot sequence.
- `errorCopy.ts` — the one map from an `ApiErrorCode` to a `common`-namespace translation key, so no
  screen ever renders `ApiError.message` (the server's raw English `statusText`). Mirrors
  `apps/customer/src/lib/errorCopy.ts`.

Business logic: none — glue and lookup tables only.

Dependencies: `@sethu/api-client` (`ApiErrorCode`), `@tanstack/react-query`.

Boundaries: no feature imports another feature's `.api.ts` through here — this folder holds only
things genuinely shared across 2+ features (Part 3.2). The session store is NOT here: it lives in
`features/auth/session.store.ts` because only that feature writes to it, even though `main.tsx`
reads it at the module level for `configureApiClient`.

Impacted modules: `main.tsx` (`queryClient.ts`), every screen that renders a failed request
(`errorCopy.ts`).
