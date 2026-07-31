# apps/provider/src/features/today

Scope: The technician's first screen after signing in — `PROVIDER_ROUTES.today === "/"`. What is
live right now, and what got done today.

Purpose: Answer the one question a technician opens the app to ask: "what do I do next, and is
anything already handled?" — without making them guess whether the app is broken or simply quiet.

## Contents

| File                    | Responsibility                                                        |
| ----------------------- | ----------------------------------------------------------------------- |
| `today.types.ts`        | Post-mapper shapes — every field required (`TodayJob`, `SplitJobs`)     |
| `today.api.ts`          | **The only data boundary.** Reads `/me/jobs` only — see below           |
| `today.api.map.ts`      | Pure mappers — `toTodayJob`, `splitJobs`                                |
| `today.constants.ts`    | Query keys                                                              |
| `today.fixtures.ts`     | Post-mapper fixtures, **imported by stories only**                      |
| `useToday.ts`           | The read: jobs split into active/completed. No `isOnline` — see below   |
| `TodayBody.tsx`         | The non-empty case — props only. Each row is a real button, wired via `onOpenJob` |
| `TodaySkeleton.tsx` · `TodayEmpty.tsx` | Standalone state components                             |

There is no `TodayScreen.tsx` in this feature any more — see below. The route target is
`pages/TodayPage.tsx`.

## Business logic

- **The wire field is `booking_id`, not `id`.** `JobResponse` (generated) has no `id` field at all —
  `toTodayJob` reads `booking_id` and maps it onto `TodayJob.id`, which is what every screen and
  `PROVIDER_ROUTES.job(id)` want to read. A row with no `booking_id` is dropped: it is a job the
  technician cannot open, and rendering it half-blank would read as broken rather than absent.
- **A row whose state cannot be parsed is dropped too**, via `parseBookingState` from `@sethu/domain`
  — never a raw string comparison. huma's `FieldsOptionalByDefault` means `state` is optional on the
  wire; a state this client's vocabulary does not recognise must not be rendered as if it were fine.
- **`isCompleted` is derived from the parsed state (`state === "COMPLETED"`)**, not from a second
  field the server sends — one source of truth for what "done" means here.
- **`splitJobs` preserves order within each group and puts active first.** `/me/jobs` already sorts
  active work first server-side; this function is what the screen actually renders from, so the
  guarantee is enforced here too, not just assumed from the response order.
- **The address line joins `line1`, `city`, `pincode`** with `, `, dropping any that are absent —
  there is no shared single-line address formatter elsewhere in this codebase (the customer app's
  address feature renders parts on separate lines instead), so this is a small local join, not a
  promoted utility.

## THE TWO EMPTY STATES ARE NOT INTERCHANGEABLE

This is the screen's whole reason to exist as more than a plain list. `TodayEmpty` reads `isOnline`
and shows one of two messages:

- **Offline** — "You are offline — go online to receive jobs." The technician must act; nothing will
  arrive until they do.
- **Online, nothing yet** — "No jobs yet — you will be notified." The technician should wait; the app
  is working correctly.

A single generic "no jobs" would leave an offline technician waiting for work that cannot arrive —
the exact failure this screen is built to prevent.

## `/me/profile` IS NO LONGER READ HERE — decoupled from `/me/jobs` on purpose

Earlier, `fetchToday` fired `listMyJobs` and `myProfile` together via `Promise.all`, and this
feature's `CLAUDE.md` recorded the accepted cost: a `myProfile` failure failed the WHOLE screen even
when `/me/jobs` had succeeded and had jobs to show. That trade-off stopped holding the moment
`features/availability/` existed to own the technician's online/offline state — at that point this
screen's only remaining use for `isOnline` was picking which empty-state copy to show, while
`features/availability/useAvailability.ts` needed the exact same field for the switch itself. Rather
than keep two features both reading, and one of them still failing the other's screen on error,
`useAvailability` now owns `GET /me/profile` as its own independent TanStack Query.

`pages/TodayPage.tsx` composes both hooks and reads `availability.online` for `TodayEmpty` — but
`today.isError`/`today.isLoading` (fed to `QueryBoundary`) come ONLY from `useToday`'s jobs query.
An availability-read failure never blanks a screen with real jobs on it: the switch itself degrades
independently (see `features/availability/CLAUDE.md` — busy/disabled until its own query resolves),
and `TodayEmpty` simply falls back to `availability.online`'s default (`false`) if that query has
not resolved yet, same as before.

## `TodayScreen.tsx` moved to `pages/TodayPage.tsx` — this feature has NO screen component any more

It used to live here as `TodayScreen.tsx`, composing `useToday` + `useAvailability` +
`usePushPermission` directly — a documented exception to "no sibling-feature imports". Review
correctly called that out: the standards-compliant answer was to introduce the `pages/` layer this
app never had, not to keep excusing the leak. `pages/TodayPage.tsx` is now the route target and the
one place `features/today/`, `features/availability/` and `features/push/` are composed; this
folder goes back to importing only `@sethu/api-client`, `@sethu/domain` and TanStack Query, same as
every other feature. See `pages/CLAUDE.md`.

That same review also caught a real bug in the old `TodayScreen.tsx`: it mounted
`useOnlineLocation` itself, so a technician who navigated away from `/` to the job or account
screen — while still ONLINE — silently stopped updating their location. `pages/AuthenticatedLayout.tsx`
(the parent of the nested route `TodayPage`, the job screen and the account screen) is where that
hook lives now, specifically because it survives navigation between all three, which one screen's
own mount never could.

## EMPTINESS BELONGS TO THE BOUNDARY HERE, unlike the catalog

`pages/TodayPage.tsx` passes `isEmpty`/`empty` to `QueryBoundary` (the default four-states wiring)
rather than handling emptiness inside `TodayBody`, the way the catalog's search screen does. The
catalog's exception exists because its empty state would otherwise hide a search box the customer
needs to keep using; this screen has no on-screen control to lose, so the simpler, boundary-owned
emptiness is correct here.

## Boundaries

- `TodayBody` stays props-only: a story of a component that reads its own query can only be driven by
  faking a transport, which is a mock wearing a different hat.
- Fixtures are post-mapper and imported by stories only.
- **No sibling-feature imports anywhere in this folder**, full stop — not even the previous
  exception. `today.api.ts`/`useToday.ts` import only `@sethu/api-client`, `@sethu/domain` and
  TanStack Query; `TodayBody`/`TodaySkeleton`/`TodayEmpty` are props-only components with no
  imports outside this folder and `@sethu/*` — `TodayBody`'s `onOpenJob` prop is how Task 13 wires
  each row to `PROVIDER_ROUTES.job(id)` WITHOUT this feature importing react-router itself:
  `pages/TodayPage.tsx` is what calls `useNavigate()` and supplies the callback (see
  `TodayBody.interaction.test.tsx` — renders the real row and clicks it, rather than merely asserting
  a prop was threaded through).
- Rows were deliberately NON-interactive from Task 9 until Task 13 (see that task's own note, now
  resolved above) — deferring the link rather than routing to a placeholder that had nothing to show.

## Impacted modules

`pages/TodayPage.tsx` (the route target `App.tsx`'s nested route now resolves `/` to, composing
this feature with `features/availability/` and `features/push/`, and — Task 13 — supplying
`TodayBody`'s `onOpenJob`); `pages/AuthenticatedLayout.tsx` (the parent route — see above);
`pages/JobPage.tsx` (Task 13 — where a tapped row actually goes); the `provider` i18n namespace's
new `today` keys; `apps/provider/src/components/states/QueryBoundary.tsx` (added alongside this
feature, mirrors the customer app's).
