# apps/provider/src/routes

Scope: The only place a provider URL is written, and the session guard. No layouts here — this app
has no tab bar (see `routes.constants.ts`'s comment) and no shell chrome shared across routes yet.

Purpose: One route table (`PROVIDER_ROUTES`) so a typo in a path is a compile error, and two guards —
`RequireSession` ("does this screen need a technician") and `RequirePushPermission` ("does this
screen need a resolved push permission") — so each question is answered in one place instead of once
per screen.

Contents:

- `routes.constants.ts` — `PROVIDER_ROUTES`. `job(bookingId)` builds a link; `jobPattern` is the
  matching `<Route path>` — kept separate for the same reason the customer app splits them: a route
  definition needs `/jobs/:bookingId` while a link needs `/jobs/abc-123`. `jobLink` (`/j/:token`) is
  the slice-1 break-glass path — a literal here, matched by `App.tsx`'s own `JobLinkRoute` function,
  which reads the token via ITS `useParams<{token}>()` and passes it to `JobScreen` as an explicit
  `{ mode: "jobToken", token }` credential prop (Task 13 — `JobScreen` no longer reads a route param
  itself for either route). See `src/lib/jobToken.ts`'s file comment for why the credential is read
  from the route param and passed explicitly per request, never through the global interceptor.
- `RequireSession.tsx` — mirrors the customer app's `RequireAuth`: redirects to `PROVIDER_ROUTES.signIn`
  with `state.from` when the session store's status isn't `"authenticated"`, and renders nothing while
  it is `"loading"` (the persisted session is still being read) rather than flashing sign-in first.
- `RequirePushPermission.tsx` — redirects to `PROVIDER_ROUTES.notificationsRequired` when
  `usePushPermission().isBlocking` is true. Mounted INSIDE `RequireSession` for `today`/`jobPattern`/
  `account` only — never around `notificationsRequired` itself (that would redirect the destination
  into itself) and never around `signIn`/`jobLink` (neither carries a session, so neither is wrapped
  in `RequireSession` either, and this guard never runs without it). **Checks
  `status === "loading"` FIRST and renders nothing (waits) rather than redirecting** — mirrors
  `RequireSession`'s own `"loading"` handling. This is a CRITICAL fix: native's permission check is
  asynchronous, so `status` starts `"loading"` on every fresh mount; reading `isBlocking` alone (which
  folds "not yet known" into "blocking") used to redirect a technician who had ALREADY granted
  permission before the real check ever resolved, with nothing left to bring them back. See
  `features/push/CLAUDE.md`'s "`"loading"` and the shared store" section for the full story.
- `RequirePushPermission.test.tsx` — the guard's redirect wiring with `usePushPermission` MOCKED
  (drives `isBlocking` directly).
- `RequirePushPermission.native-resolution.test.tsx` — the CRITICAL regression test, with
  `usePushPermission` NOT mocked: mocks the Capacitor plugins underneath it instead, so the real
  async `"loading"` → `"granted"` resolution is exercised. Fails against the pre-fix guard (see the
  file's own comment for the verified failure mode).
- `RequirePushPermission.rejected-check.test.tsx` — a LATENT-BUG regression test: mocks
  `checkPermissions()` to REJECT (an unconfigured push plugin — no Firebase config files supplied
  yet — is exactly this shape) and asserts the guard still redirects to `notificationsRequired`
  rather than rendering nothing forever. `usePushPermission.ts`'s `refresh()` now falls back to
  `"prompt"` on rejection instead of leaving `status` stuck at `"loading"`.

Business logic: none beyond the two redirect decisions above.

Dependencies: `../features/auth/session.store` (`useSession`), `../features/push/usePushPermission`,
`react-router`.

Boundaries: `RequireSession` reads only `status` from the session store — it does not touch `token`
directly, so a screen's own data fetching is what actually needs it, not the guard.
`RequirePushPermission` reads `status` (to wait on `"loading"`) and `isBlocking` — the latter is the
same value Task 10's availability switch reads, so the two can never disagree about what "blocked"
means. This folder never imports a feature's UI, only its guard-relevant state.

Impacted modules: every route in `App.tsx` except `/sign-in` and `/j/:token` wraps in
`RequireSession`; `today`/`jobPattern`/`account` additionally wrap in `RequirePushPermission`. Tasks
10–13 route their screens through both the same way.
