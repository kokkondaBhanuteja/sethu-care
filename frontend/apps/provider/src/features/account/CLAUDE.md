# apps/provider/src/features/account

Scope: The technician's own account — cash standing, the clearing log, language, sign out, and the
build stamp. Not the availability switch (`features/availability/`) and not push permission
(`features/push/`) — this feature reads `standing` as a plain prop, it does not fetch it itself. Not
a route target either: `pages/AccountPage.tsx` is what `App.tsx`'s `account` route resolves to.

Purpose: Answer three questions a technician asks about their own money and their own app: "how much
am I currently holding", "can I prove what I already handed over", and "can I read this in a
language I'm actually comfortable in".

## Contents

| File                       | Responsibility                                                                 |
| --------------------------- | ------------------------------------------------------------------------------ |
| `account.types.ts`          | Post-mapper shapes (`CashPosition`, `CashDeposit`) and `AccountStanding`         |
| `account.constants.ts`      | The cash query key; `LANGUAGE_NAMES`/`LANGUAGE_OPTIONS` (duplicated from `apps/customer`, see its own comment) |
| `account.api.ts`            | **The only data boundary.** `fetchCashPosition` — GET /me/cash only              |
| `account.api.map.ts`        | Pure mappers — `toCashPosition`, `resolveReceiverName`                          |
| `account.api.map.test.ts`   | Every mapping rule, including the self-deposit suppression                     |
| `account.fixtures.ts`       | Post-mapper fixtures, **imported by stories only**                              |
| `useAccount.ts`             | The cash read. Does NOT own `standing`/`online` — see below                     |
| `useLanguage.ts`            | Binds the stored language preference to i18n, in both directions (duplicated from `apps/customer`) |
| `CashCard.tsx`               | The read-only balance — **no deposit action**, see its own comment              |
| `ClearingLog.tsx`           | Recent deposits: amount, date, receiver — or "No handovers recorded yet"        |
| `LanguageSheet.tsx`         | The three-option picker, a bottom sheet (duplicated from `apps/customer`)        |
| `AccountBody.tsx`           | The screen body — props only                                                    |
| `AccountSkeleton.tsx`       | Standalone loading state                                                        |
| `AccountBody.stories.tsx`   | Active · suspended · blocked · cash with deposits · cash with none · loading · error · signing out |

There is no `AccountScreen.tsx` in this feature. `pages/AccountPage.tsx` is the route target and the
data-owning half — see "Why this composes in `pages/`, not here" below.

## Business logic

### Cash is READ-ONLY — there is no deposit action, and that is deliberate

`CashCard.tsx` has no button to clear the balance. Clearing goes through the admin's
deposit-on-behalf path (`POST /ops/bookings/{id}/cash-deposit`), never through this app, so every
clearing has an accountable second party — an admin who was actually handed the cash. A technician
marking their own balance cleared with nobody else vouching for it is exactly the gap this design
closes. The missing button is not an unfinished feature; it is the point.

### The clearing log exists so read-only does not mean opaque

`ClearingLog.tsx` shows what has already been handed over — amount, date, and (when it is someone
else) the receiver — so a technician can tell "not yet recorded" from "never recorded", and prove
later what they already paid. Its empty state is **"No handovers recorded yet"**, never "no data":
the distinction between "I genuinely have not cleared anything" and "the screen is broken" is the
entire reason this log exists, and a generic empty sentence answers neither question.

A deposit with no `deposited_at` proves nothing and is dropped by `toCashPosition` — see
`account.api.map.ts`'s comment on `toCashDeposit`. A deposit with no `booking_id` is dropped for the
same reason `today.api.map.ts` drops a job with no `booking_id`: no stable identity for its list key.

### Self-deposit suppression — the receiver's name is hidden when it is the technician's own

`GET /me/cash`'s `recent_deposits[].received_by_name` can legitimately be the SIGNED-IN
TECHNICIAN'S OWN NAME: a self-deposit sets the acting party to the technician, so the backend
honestly reports the technician as the receiver of their own deposit. Rendered verbatim, that reads
as nonsense in a log whose entire question is "who has my money now" — worse, it actively misreports
the technician's own outstanding liability by implying someone else took custody when nobody did.

`account.api.map.ts`'s `resolveReceiverName(receivedByName, technicianName)` suppresses (returns
`null`) whenever the two names match after trimming whitespace, and passes the name through
unchanged otherwise — including when there is no `technicianName` to compare against at all (this
function's own unit tests, most obviously). The comparison is a plain, case-SENSITIVE, trimmed
string equality: both names come from the same source of truth (`identity.Service`), so a real
self-deposit matches exactly, and loosening the comparison further (case-folding, partial match)
risks the one failure this suppression must never cause — hiding a real second party who happens to
share a similar-looking name.

**Compared against the SESSION's `name`, not a technician id** — `features/auth/session.store.ts`'s
`TechnicianSession` deliberately carries no id (see that store's file comment: "nothing anywhere
reads it"). `name` is the one technician identity this app still holds client-side, so it is the
only honest thing to compare against. `pages/AccountPage.tsx` is what reads
`useSession((state) => state.name)` and threads it into `useAccount`/`fetchCashPosition` — this
feature never imports `features/auth/` directly (see "Why this composes in `pages/`" below).

### Standing: the state and "contact support" — never a reason

`StandingBanner` (inside `AccountBody.tsx`) shows only when `standing !== "ACTIVE"`, and reuses the
SAME copy the availability switch already shows for the same two states
(`availability.suspendedStanding`/`availability.blockedStanding`) rather than near-duplicate strings.
`GET /me/profile` sends the enum alone — deliberately no reason code and no ops note (see
`features/availability/availability.api.ts`'s `ProviderStanding` comment) — because echoing either
would tip off a technician under investigation. Inventing a reason here would be a guess this screen
has no basis for making.

## Why this composes in `pages/`, not here

There is no `AccountScreen.tsx` in this folder. Composing this feature's cash data with
`features/availability/useAvailability.ts`'s `standing` (Task 10 already owns that query — see
`useAccount.ts`'s own comment on why this feature does not add a second one) and
`features/auth/session.store.ts`'s `name` (for the self-deposit comparison above) would require this
feature to import two sibling features directly, which ENGINEERING-STANDARDS Part 1.3 forbids.
`pages/AccountPage.tsx` is where all three meet — mirroring exactly how `pages/TodayPage.tsx`
composes `features/today/` + `features/availability/` + `features/push/`. See `pages/CLAUDE.md`.

## Sign out

Sign-out is wired to `signOutAndUnregisterDevice()` (`src/lib/signOut.ts`), called from
`pages/AccountPage.tsx` — NEVER `useSession.getState().signOut()` directly. That function unregisters
this device's push token BEFORE clearing the session; reversing or skipping that order leaves the
next technician to hold this handset receiving the previous one's job notifications. See
`lib/signOut.ts`'s own comment and its pinned-order test.

## Language

`useLanguage.ts` and `LanguageSheet.tsx` are duplicated from `apps/customer/src/features/account/`
verbatim (see each file's own comment) rather than promoted to a shared package — the same accepted
cost `apps/provider/src/features/auth/auth.phone.ts` already pays. Promote if a third app needs
either.

## Dependencies

`@sethu/api-client` (`myCashPosition`, `CashDepositResponse`, `MyCashOutputBody`), `@sethu/domain`
(`formatRupeeString` — **never** `paiseToRupeeString`, which is the SEND format, see
`account.api.map.ts`'s file comment), `@sethu/core` (`usePreferences`, via `useLanguage.ts`),
`@sethu/i18n` (`provider` namespace, `account.*` keys; `supportedLanguages`, `isSupportedLanguage`,
`loadLanguage`), `@sethu/ui-web` (`Button`, `Sheet`, `Skeleton`, `cn`), `@tanstack/react-query`,
lucide-react.

## Boundaries

- **No sibling-feature imports, full stop.** Nothing in this folder imports `features/availability/`
  or `features/auth/` — `standing` and `technicianName` arrive as plain arguments/props (mirrors
  `AvailabilitySwitch`'s `isPushBlocked` prop in `features/availability/`).
- `AccountBody`/`CashCard`/`ClearingLog` stay props-only — Storybook drives every state from args, no
  transport, no store.
- `resolveReceiverName` and `toCashPosition` are exported specifically so the suppression rule is
  testable independent of a running query or a rendered component — do not inline either back into a
  component or a hook.
- **Never render `paiseToRupeeString`'s output.** `/me/cash`'s money fields arrive as already-decimal
  strings; every one of them goes through `formatRupeeString`, never the send-format helper.

## Impacted modules

`pages/AccountPage.tsx` (the route target — composes this feature with `features/availability/` and
reads `features/auth/session.store.ts` for the technician's name); `App.tsx`'s `account` route (now
resolves to the real page, replacing the placeholder); `src/lib/signOut.ts` (its own comment noted
this feature as the eventual caller — it now is); the `provider` i18n namespace's new `account.*`
keys.
