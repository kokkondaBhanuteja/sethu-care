# apps/provider/src/features/today

Scope: The technician's first screen after signing in — `PROVIDER_ROUTES.today === "/"`. What is
live right now, and what got done today.

Purpose: Answer the one question a technician opens the app to ask: "what do I do next, and is
anything already handled?" — without making them guess whether the app is broken or simply quiet.

## Contents

| File                    | Responsibility                                                        |
| ----------------------- | ----------------------------------------------------------------------- |
| `today.types.ts`        | Post-mapper shapes — every field required (`TodayJob`, `SplitJobs`)     |
| `today.api.ts`          | **The only data boundary.** Reads `/me/jobs` and `/me/profile` in parallel |
| `today.api.map.ts`      | Pure mappers — `toTodayJob`, `splitJobs`                                |
| `today.constants.ts`    | Query keys                                                              |
| `today.fixtures.ts`     | Post-mapper fixtures, **imported by stories only**                      |
| `useToday.ts`           | The read: jobs split into active/completed, plus `isOnline`             |
| `TodayBody.tsx`         | The non-empty case — props only                                        |
| `TodaySkeleton.tsx` · `TodayEmpty.tsx` | Standalone state components                             |
| `TodayScreen.tsx`       | Data-owning screen: `useToday` + `QueryBoundary` + `TodayBody`           |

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
(from `GET /me/profile`, via `useToday`) and shows one of two messages:

- **Offline** — "You are offline — go online to receive jobs." The technician must act; nothing will
  arrive until they do.
- **Online, nothing yet** — "No jobs yet — you will be notified." The technician should wait; the app
  is working correctly.

A single generic "no jobs" would leave an offline technician waiting for work that cannot arrive —
the exact failure this screen is built to prevent. `TodayEmpty` only **reads** `isOnline`; the
availability SWITCH that changes it is a later task, deliberately not built here.

## Both reads are fetched together, on purpose — and the trade-off that comes with it

`fetchToday` fires `listMyJobs` and `myProfile` in parallel (mirrors `fetchCatalog`'s two parallel
unauthenticated reads). Only the EMPTY case actually needs `isOnline` — a technician with active jobs
never sees `TodayEmpty` — but they are still fetched together rather than only fetching the profile
when the job list turns out empty. The accepted cost: a `myProfile` failure fails the whole screen
even when `/me/jobs` succeeded and had jobs to show. That is a real trade-off, not an oversight —
building partial-degradation logic for a profile read that should be at least as reliable as the jobs
read it is paired with was judged not worth the complexity here. Worth revisiting if that assumption
stops holding.

## EMPTINESS BELONGS TO THE BOUNDARY HERE, unlike the catalog

`TodayScreen` passes `isEmpty`/`empty` to `QueryBoundary` (the default four-states wiring) rather than
handling emptiness inside `TodayBody`, the way the catalog's search screen does. The catalog's
exception exists because its empty state would otherwise hide a search box the customer needs to keep
using; this screen has no on-screen control to lose, so the simpler, boundary-owned emptiness is
correct here.

## Boundaries

- `TodayBody` stays props-only: a story of a component that reads its own query can only be driven by
  faking a transport, which is a mock wearing a different hat.
- Fixtures are post-mapper and imported by stories only.
- No sibling-feature imports. Task 13 links each row to `PROVIDER_ROUTES.job(id)` — this feature
  produces the id, it does not wire the navigation itself.
- No availability switch here — reading `online` is this task's whole involvement with it.

## Impacted modules

`App.tsx`'s route table (`/` now resolves to `TodayScreen` instead of a placeholder), the `provider`
i18n namespace's new `today` keys, and `apps/provider/src/components/states/QueryBoundary.tsx`, added
in this change (mirrors the customer app's) since this is the first feature in this app to need the
full four-states boundary rather than a static placeholder.
