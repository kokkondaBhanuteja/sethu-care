# apps/customer/src/features/account

Scope: The Account tab — who is signed in, the language switch, sign out, and the build stamp.

Purpose: The smallest real vertical in the customer app, built first on purpose: it is the screen that
proves the locale toolbar and the language pipeline before any bigger screen depends on them.

## Contents

| File                       | Responsibility                                                                 |
| -------------------------- | ------------------------------------------------------------------------------ |
| `account.constants.ts`     | `LANGUAGE_NAMES` / `LANGUAGE_OPTIONS`, derived from `@sethu/i18n`'s `supportedLanguages` |
| `useLanguage.ts`           | Binds the stored language preference to i18n in both directions                |
| `AccountBody.tsx`          | The screen body — **props only**, no stores, no fetching                       |
| `AccountScreen.tsx`        | The data-owning half: reads session + language + `useSubscription`, composes the shell |
| `MembershipCard.tsx`       | The quiet subscription's ONE visible surface on this app — see below           |
| `account.fixtures.ts`      | Post-mapper `Membership` fixtures, imported by stories/tests only              |
| `LanguageSheet.tsx`        | The three-option picker, a bottom sheet                                        |
| `AccountBody.stories.tsx`  | Signed-in, anonymous, long name, Telugu, picker-open, plus the six membership states below |
| `MembershipCard.test.tsx`  | Non-member/loading/error render nothing; a lapsed date adds no warning         |

## The quiet subscription — this tab is one of its two allowed surfaces

Full design: `docs/superpowers/specs/2026-08-01-quiet-subscription-design.md`. Per its Surfaces
table, Account is the ONLY screen that shows a member's plan at all — everywhere else in the app
(home, catalog, service detail, live tracking, history) shows nothing, ever.

- **`membership: Membership | null` flows straight from `useSubscription()` (`queries/`) to
  `MembershipCard`, unbranched.** `AccountBody`/`AccountScreen` never inspect it, compute a percent,
  or compare a date — that logic lives entirely inside `MembershipCard`, so there is exactly one
  place that could leak the feature, and it is a component whose whole job is a single `if
  (!membership) return null`.
- **`null` covers three unrelated cases and nothing here may tell them apart:** never subscribed, a
  lapsed grant (the backend already answers this identically to "never had one" —
  `internal/subscription.Service.MySubscription`), and a read that is loading or failed. See
  `useSubscription`'s own doc comment. That is why `AccountBody`'s prop is `Membership | null` with
  no sibling `isLoading`/`isError` — a prop that could distinguish them is a prop that could
  accidentally be used to.
- **No skeleton, no error banner for this card, ever.** A loading skeleton shaped like a plan card is
  itself a trace a non-member could see flash by before it resolves to nothing; a failed read must
  not make the screen look broken. Both render exactly like `NonMember` — see the three stories
  making that explicit (`NonMember`, `Loading`, `SubscriptionReadFailed`).
- **`useSubscription(status === "authenticated")`** — disabled while anonymous. This tab is public
  (see below), and `/me/subscription` needs a session; firing it anyway would be a guaranteed 401 for
  nothing, not a privacy issue by itself, but there is no reason to make the call at all.
- **`MembershipCard` does no date comparison of its own.** The design doc: "a lapsed member is not an
  error state... the Account screen states what is true and stops." Concretely: no `validUntil <
  now` check, no "expired" styling, no nag — whatever the server (or, in the `LapsedMember`
  story/fixture, a deliberately past-dated test double) says is what prints, unconditionally.

## Business logic

- **Language options are NEVER translated.** Each is labelled in its own script ("हिन्दी", not
  "Hindi"). Localise them and a customer stranded in a script they cannot read has no way out, because
  every option would render in the language they are trying to leave. The sheet's title is localised;
  that is fine, because the list is still recognisable by script.
- **The tab is PUBLIC — not behind `RequireAuth`**, unlike the rest of the funnel tail. It owns the
  language switch, and someone who cannot read English needs that switch *before* they can get through
  sign-in. Gating it would strand exactly the customers trilingual support exists for. With no session
  the body drops the sign-out affordance and shows `account.guest`.
- **The stored language must be applied after hydration, not at boot.** `main.tsx` calls
  `initI18n(detectBrowserLanguage())` because preferences hydrate asynchronously and the stored value
  cannot be read synchronously. Without `useLanguage`'s effect, a customer who deliberately picks
  Telugu is back in English on the next launch — a setting that silently forgets is worse than one
  never offered. `language: null` means "not read yet" and is deliberately distinct from "no
  preference": applying the detected language over a stored one every boot IS the bug.
- **`loadLanguage` before `changeLanguage`.** hi and te are lazily-loaded bundles; switching to one
  that has not arrived renders raw key paths (`account.title`) for a frame or two.
- **Persist before applying.** A failed bundle fetch on a bad connection then still leaves the next
  launch correct, rather than silently reverting the choice.

## Dependencies

`@sethu/core` (`useSession`, `usePreferences`), `@sethu/i18n` (`supportedLanguages`,
`isSupportedLanguage`, `loadLanguage`), `@sethu/ui-web` (Button, Sheet, cn), `layouts/`, `lib/env`,
`lib/signOut` (`signOutAndUnregisterDevice` — see below), `queries/useSubscription`
(`AccountScreen.tsx` only — `MembershipCard.tsx` takes the resolved `Membership | null` as a prop
and imports only `queries/subscription.types` for the type). Sign-out copy comes from
`common:actions.signOut` rather than a duplicate in this namespace.

## Sign-out unregisters this device's push token first

`AccountScreen.tsx`'s "Sign out" button calls `signOutAndUnregisterDevice()` (`../../lib/signOut`),
not `useSession`'s `signOut` directly. `DELETE /me/devices/{token}` is scoped to `/me/` and needs a
still-valid session token, so the unregister call must run BEFORE the session is cleared — otherwise
a shared or returned handset keeps receiving the previous customer's booking notifications. See
`src/lib/CLAUDE.md` for the full rationale and `src/lib/signOut.test.ts` for the order-pinning test.

## Boundaries

- `AccountBody` must stay props-only. A story of a component that reads its own stores can only be
  driven by faking one, and a fake store is a mock with a different name.
- No sibling-feature imports.

`AccountScreen`'s `AppBar` mounts `layouts/DesktopNav.tsx` in its `actions` slot (visual-design pass;
see `src/layouts/CLAUDE.md`) alongside the usual `tabBar={<TabBar />}`. `AccountBody` centers at
`max-w-3xl` on a wide viewport, matching the other tab-root screens' reading width.

## Impacted modules

The `account` i18n namespace, `App.tsx`'s route table, and every screen that will later rely on the
language having been restored (all of them).
