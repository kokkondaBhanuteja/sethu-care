# apps/provider/src/routes

Scope: The only place a provider URL is written, and the session guard. No layouts here — this app
has no tab bar (see `routes.constants.ts`'s comment) and no shell chrome shared across routes yet.

Purpose: One route table (`PROVIDER_ROUTES`) so a typo in a path is a compile error, and one guard
(`RequireSession`) so "does this screen need a technician" is answered in one place instead of once
per screen.

Contents:

- `routes.constants.ts` — `PROVIDER_ROUTES`. `job(bookingId)` builds a link; `jobPattern` is the
  matching `<Route path>` — kept separate for the same reason the customer app splits them: a route
  definition needs `/jobs/:bookingId` while a link needs `/jobs/abc-123`. `jobLink` (`/j/:token`) is
  the slice-1 break-glass path — a literal here, matched by `JobScreen`'s own `useParams<{token}>()`,
  which is also how that screen gets the token: see `src/lib/jobToken.ts`'s file comment for why the
  credential is read from the route param and passed explicitly per request, never through the
  global interceptor.
- `RequireSession.tsx` — mirrors the customer app's `RequireAuth`: redirects to `PROVIDER_ROUTES.signIn`
  with `state.from` when the session store's status isn't `"authenticated"`, and renders nothing while
  it is `"loading"` (the persisted session is still being read) rather than flashing sign-in first.

Business logic: none beyond the redirect decision above.

Dependencies: `../features/auth/session.store` (`useSession`), `react-router`.

Boundaries: `RequireSession` reads only `status` from the session store — it does not touch `token`
directly, so a screen's own data fetching is what actually needs it, not the guard. This folder
never imports a feature's UI, only its guard-relevant state.

Impacted modules: every route in `App.tsx` except `/sign-in` and `/j/:token` wraps in
`RequireSession`; Tasks 9–13 route their screens through it the same way.
