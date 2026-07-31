# packages/i18n (@sethu/i18n)

Scope: i18next setup + type-safe resources for en/hi/te. All user-facing text in the product lives here.
Purpose: One localization pipeline: initI18n(language), detectBrowserLanguage(), typed t() keys (wrong key = compile error), locales as namespace JSON per feature area.
Contents: src/config.ts (init + language detection + `translate()`), src/resources.ts (namespace registry + type augmentation), src/bundles/{en,hi,te}.ts (one module per locale), src/index.ts (re-exports incl. useTranslation), locales/{en,hi,te}/.

`translate(key, namespace = "common")` (Task 17) is the one non-hook accessor: for code that runs
outside a component and so cannot call `useTranslation()` — apps/customer's and apps/provider's
`lib/toast.ts` are the first callers, translating an `ApiErrorCode` to text before handing it to
`@sethu/ui-web`'s promoted `queueToast()`, which must never import this package itself. Safe to call
from a `MutationCache.onError` hook built at module scope: the hook only RUNS once a mutation
actually fails, well after `initI18n()` has resolved during boot.

## Namespaces

`common` holds ONLY what every app shares: appName, generic actions, error/offline/not-found copy,
and the tab labels. Everything else is one namespace per feature folder — `auth`, `booking`, `jobs`,
`catalog`, `address`, `account`, `live`, plus `admin*` for the console.

The customer namespaces were carved out of `common`, which had accumulated `home`, `address`,
`profile`, `offers` and `search` groups against the stated one-namespace-per-feature rule. It was
free to do: those keys had no consumers yet. The hi/te translations moved with them, so nothing was
retranslated or lost.

`live` (the booking-tracking screen) is the one genuinely new namespace. Its hi/te files are ENGLISH
PLACEHOLDERS behind a recorded Part 15 exception — real copy lands in one data-only change before the
demand test. Trilingual is a feature of this product, not a nicety: the placeholder must not survive
to launch, and `pnpm i18n:check` cannot catch it because it compares key sets, not languages.

`provider` (the technician's session sign-in, its today screen, the push-permission gate, and its
still-not-built placeholder screens, slice 2 of `apps/provider`) is the other new namespace, under
the same recorded exception as `live`: hi/te are English placeholders, not real translations, until a
follow-up data-only change replaces them. `jobs` (slice 1's namespace, also used by `apps/provider`)
is unaffected and keeps its real hi/te copy.

## Rules

Business logic: none — text and wiring only.
Dependencies: i18next, react-i18next.
Boundaries: every key exists in ALL THREE locales (pnpm i18n:check gates CI); no Expo/DOM-lib dependencies (structural typing for navigator); apps pass/override the language — this package never reads device APIs.
Impacted modules: every screen with text; a missing locale key fails CI workspace-wide.
