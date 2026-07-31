# packages/i18n (@sethu/i18n)

Scope: i18next setup + type-safe resources for en/hi/te. All user-facing text in the product lives here.
Purpose: One localization pipeline: initI18n(language), detectBrowserLanguage(), typed t() keys (wrong key = compile error), locales as namespace JSON per feature area.
Contents: src/config.ts (init + language detection + `translate()`), src/config.test.ts (`translate()`'s
own tests — this package's first, `vitest.config.ts` added alongside), src/resources.ts (namespace
registry + type augmentation), src/bundles/{en,hi,te}.ts (one module per locale), src/index.ts
(re-exports incl. useTranslation), locales/{en,hi,te}/.

`translate(key, namespace = "common")` (Task 17) is the one non-hook accessor: for code that runs
outside a component and so cannot call `useTranslation()` — apps/customer's and apps/provider's
`lib/toast.ts` are the first callers, translating an `ApiErrorCode` to text before handing it to
`@sethu/ui-web`'s promoted `queueToast()`, which must never import this package itself. Safe to call
from a `MutationCache.onError` hook built at module scope: the hook only RUNS once a mutation
actually fails, well after `initI18n()` has resolved during boot. `config.test.ts` pins the risk this
creates directly: one test asserts it reads the language `i18n` currently has, a second switches
language BETWEEN two calls and asserts the second call sees the new one — the case that would catch
`translate()` quietly closing over a language captured once instead of reading it live every call.

**Not a general pattern — a narrow escape hatch.** The stronger alternative, not taken: queue the
`ApiErrorCode` itself (as a small `ReactNode` element that calls `useTranslation()` internally, since
`QueuedToast.title` only requires `ReactNode`) and resolve it at RENDER time inside each app's
`Toaster` wrapper, which already holds the hook. That would close the locale-switch-mid-toast gap
`translate()` leaves open (see `packages/ui-web/CLAUDE.md`'s toast section) for free, via React's own
re-render-on-language-change. `translate()` was chosen instead because it keeps `@sethu/ui-web`'s
`QueuedToast` fully generic — a plain resolved string, with no app-specific rendering logic threaded
through the package boundary — at the cost of exactly that gap. Treat `translate()` as scoped to
short-lived, fire-and-forget copy (a toast). A caller reaching for it to translate anything
longer-lived loses re-render-on-locale-change silently; that caller should use `useTranslation()`
instead, or push the render-time resolution up into their own component the way the alternative above
would.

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
