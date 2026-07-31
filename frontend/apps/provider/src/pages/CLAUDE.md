# apps/provider/src/pages

Scope: Route targets, and the layout that wraps them. New in this change — this app previously
composed features directly inside `features/today/TodayScreen.tsx`, which review correctly called
a "no sibling-feature imports" violation rather than a documented exception. Mirrors
`apps/admin/src/pages` (`pages/` compose `features/`; a page never implements business logic).

Purpose: give this app a place cross-feature composition is ALLOWED to happen, so no feature folder
has to import another one to render a real screen.

## Contents

| File                       | Responsibility                                                                 |
| --------------------------- | ---------------------------------------------------------------------------------- |
| `TodayPage.tsx`             | Route target for `PROVIDER_ROUTES.today === "/"`. Composes `features/today/` (jobs), `features/availability/` (the switch), `features/push/` (`isPushBlocked`) — and (Task 13) supplies `TodayBody`'s `onOpenJob`, navigating to `PROVIDER_ROUTES.job(id)`. |
| `AccountPage.tsx`           | (Task 11) Route target for `PROVIDER_ROUTES.account`. Composes `features/account/` (cash, clearing log, language, sign out) and `features/availability/` (`standing`, reused — not a second `/me/profile` query). Does NOT read `features/auth/session.store.ts` any more — the self-deposit suppression `features/account/account.api.map.ts`'s `resolveReceiverName` used to need a technician name for is now server-side (see that feature's `CLAUDE.md`). |
| `JobPage.tsx`               | (Task 13) Route target for `PROVIDER_ROUTES.jobPattern` (`/jobs/:bookingId`). Reads `bookingId` from its OWN `useParams()` and renders `MobileShell`+`AppBar` (a back button to Today) around `features/job/JobScreen.tsx`, passed an explicit `{ mode: "session", bookingId }` credential. |
| `AuthenticatedLayout.tsx`   | The parent element for the nested route `today`/`jobPattern`/`account` share (see `App.tsx`). Renders only `<Outlet />`; its entire job is holding `useOnlineLocation` somewhere that survives navigation between those three screens. |

## Business logic

None here beyond wiring — if a page needs a decision (`resolveAvailabilityAction`,
`shouldTrackLocation`, `splitJobs`, …), that logic lives in the feature it belongs to and the page
only calls it. See each feature's own `CLAUDE.md`.

## THE BUG THIS FOLDER FIXES: the location watch used to die on navigation

Before this change, `useOnlineLocation` was called inside `features/today/TodayScreen.tsx` alone.
`TodayScreen` is `PROVIDER_ROUTES.today`'s route element — navigating to `/jobs/:id` or `/account`
unmounted it, and the location watch with it, while the technician was still ONLINE. That is
precisely the idle-online population dispatch ranks on (see `features/availability/CLAUDE.md`'s
correction on this). It regressed silently: no error, no symptom, `last_lat`/`last_lng` simply stop
updating and dispatch quietly ranks on the sentinel again. It was harmless only because `job` and
`account` were still placeholders with nothing to navigate to — the moment Task 11/13 gave them
real content, a technician would hit this on their very first job.

`AuthenticatedLayout` fixes it by being a REACT-ROUTER NESTED ROUTE's parent element: `App.tsx`
mounts it once, above `today`/`jobPattern`/`account` as children, so it stays mounted across every
navigation between them — only the `<Outlet />`'s content swaps. `useOnlineLocation` does not care
which screen is active; its trigger is `shouldTrackLocation(online, appActive, permission)`, a pure
function of state that has nothing to do with which route rendered it (see
`features/availability/useOnlineLocation.ts`). This layout is simply the one place stable enough to
hold it.

## Boundaries

- Pages import features; features do not import pages, and (as of this change) do not import each
  other either.
- `AuthenticatedLayout` renders NOTHING of its own besides `<Outlet />` — no chrome, no loading
  state. It is not a shell; `MobileShell`/`AppBar` stay owned by each page (`TodayPage`,
  `AccountPage`, `JobPage`).
- `JobPage` is NOT the only place `features/job/JobScreen.tsx` is mounted — `App.tsx`'s own
  `JobLinkRoute` mounts it directly for the break-glass route (`/j/:token`), with a bare `<main>`
  instead of this folder's `MobileShell`. That route has no session and shares no chrome with the
  three pages here, so it deliberately stays in `App.tsx` rather than gaining a fourth page in this
  folder. See `features/job/CLAUDE.md`'s "Composed in `pages/`, and in `App.tsx`".
- Keep pages thin: a page reads route params, composes feature hooks/components, and picks a
  variant if one exists (this app has none yet — no desktop/mobile split, unlike `apps/admin`). If a
  page starts accumulating its own business logic, that logic has drifted from the feature it
  belongs to.

## Dependencies

`react-router` (`Outlet`, `useNavigate`, `useParams` — `JobPage.tsx` — `useState` for the language
sheet), `@sethu/i18n`, `@sethu/ui-web` (`AppBar`, `MobileShell`), `../features/today/*`,
`../features/availability/*`, `../features/push/usePushPermission`, `../features/account/*`,
`../features/job/JobScreen` (`JobPage.tsx` only), `../lib/signOut`, `../lib/env`,
`../components/states/QueryBoundary`, `../routes/routes.constants`. `AccountPage.tsx` no longer
imports `../features/auth/session.store` — the self-deposit suppression that was its only reason to
read `name` moved server-side; see `features/account/CLAUDE.md`.

## Impacted modules

`App.tsx` (nested route: `AuthenticatedLayout` is now the parent element for
`today`/`jobPattern`/`account`, each still individually wrapped in `RequireSession` +
`RequirePushPermission`; `TodayPage` replaces `features/today/TodayScreen.tsx` as the `today` route's
element, `AccountPage` replaces the `account` placeholder as Task 11, `JobPage` replaces the
`jobPattern` placeholder as Task 13 — and `App.tsx` gained its own small `JobLinkRoute` for the
break-glass route, which this folder does NOT own); `features/today/CLAUDE.md`,
`features/availability/CLAUDE.md` (both updated to drop the "sibling-feature import" exception they
used to document, now that this folder exists); `features/account/CLAUDE.md` (documents why it has no
`AccountScreen.tsx` of its own — this file is that screen); `features/job/CLAUDE.md` (documents the
two mount points for `JobScreen` — this folder's `JobPage` and `App.tsx`'s `JobLinkRoute`).
