# apps/customer

Scope: The customer-facing SPA — web (customer website) and the Capacitor iOS/Android customer app from one responsive codebase. Nothing admin/provider-specific belongs here.
Purpose: Book on-demand home services, track the job live, verify via dual OTP, pay, review. Flows: docs/workflows/customer-workflow.md (60s cancel window; history = Booked + Completed only).
Contents: src/main.tsx (boot: platform stamp, api client, i18n, query client), src/App.tsx (the route table — also mounts `usePushNotificationListeners()` app-lifetime and composes `features/push/PushOptInPrompt` into the live-booking route), src/lib/ (env, query client, errorCopy, toast.ts, signOut.ts — see rule 5 and src/lib/CLAUDE.md), src/routes/ (routes.constants + RequireAuth), src/layouts/ (TabBar and DesktopNav — MobileShell/AppBar/ActionBar moved to @sethu/ui-web, see rule 4), src/components/ (app-shared UI used by 2+ features — `states/`: ErrorState, QueryBoundary, Toaster, see rule 5; `address/`: the pick-or-add-an-address block shared by the booking flow's address step and the appliance store's checkout — see src/components/CLAUDE.md), src/features/push/ (device push registration — a CONVENIENCE, never a gate; see its own CLAUDE.md for how this differs from apps/provider's hard permission gate), src/queries/ (app-shared cross-feature state — `useSubscription` (the quiet subscription's customer-side read, `features/account` + `features/booking`), the persisted cart store (`features/store` + `features/cart`), and the saved-addresses read plus `useAddressPicker` (`features/address` + `features/cart`); see that folder's own CLAUDE.md), src/index.css (safe-area properties only), vitest.config.ts (new — this app had no test runner before the push feature), .storybook/, capacitor.config.ts (in.sethucare.customer), ios/ android/ (committed Capacitor projects, now including @capacitor/push-notifications).

## The five rules this shell is built on

1. **No `@theme` block.** The console has one; that is a recorded Part 15 exception for Ops Mode (px
   grid, 14px body, 56px rows) tuned for an operator scanning a desktop queue. Copying it here would
   make a consumer app operator-dense and silently reopen a closed exception.
2. **Safe areas are `--safe-*` custom properties, never rules on `header`/`nav`.** The earlier version
   styled those element selectors with `!important`, which worked while this was three placeholder
   files: with features, every in-screen `<nav>` — a segmented control, a filter row — would inherit
   tab-bar padding behind an `!important` no component could override.
3. **`ErrorState` never renders `error.message`.** `normalizeError` fills it from the server's
   `statusText` (English: "Not Found", "Unprocessable Entity"). The console tolerates that because it
   is English-only by spec; this app ships hi/te, so copy is keyed off `error.code` and an unmapped
   code falls back to the generic sentence rather than leaking the raw string.
4. **The shell lives in `@sethu/ui-web` now — `TabBar` is the one piece that stays here.**
   `MobileShell`, `AppBar` and `ActionBar` were promoted to the shared package when the provider app
   needed the same chrome (apps never import apps). They were originally described as "already
   props-only, so it's a move" — that was false: `AppBar` and `TabBar` both imported `@sethu/i18n`,
   which the package contract forbids outright, and `AppBar` resolved its own back button via
   `useNavigate()`, which the package must not own either. `AppBar` now takes `backLabel` and `onBack`
   as props; every call site here supplies `useNavigate()` and `t("actions.back")` from the `common`
   namespace itself.
   `TabBar` STAYS here, unmoved, because it reads `TABS` from this app's own `routes.constants` — route
   vocabulary has no business in a shared package, and the provider app has no tabs at all.
   `MobileShell` takes it as a `tabBar?: ReactNode` **slot** instead of a component, which removes the
   dependency rather than relocating it. Tabs and the action bar stay mutually exclusive by
   construction: `MobileShell` suppresses `tabBar` whenever `actionBar` is present, so a customer
   mid-booking cannot wander out by tapping a tab — and two bars never stack over the home indicator.
   Every screen that mounts a `tabBar` or `actionBar` passes `platform={currentPlatform()}` (from
   `@sethu/core`) through to `MobileShell`/`ActionBar` too, so the bottom chrome gets its iOS/Android
   treatment (`packages/ui-web/CLAUDE.md`) — omitted only on screens with neither, where it would be
   inert.
   `layouts/DesktopNav.tsx` is `TabBar`'s desktop replacement, for the same route-vocabulary reason it
   cannot live in `@sethu/ui-web` either: it reads the same `TABS`. `TabBar` bakes `md:hidden` into its
   own root class unconditionally, and every tab-root screen (`CatalogScreen`, `HistoryScreen`,
   `AccountScreen`) passes `<DesktopNav className="hidden md:flex" />` into `AppBar`'s `actions` slot —
   the two are mutually exclusive by construction, the same reasoning as tabs vs. the action bar, not a
   convention every screen has to remember. A bottom tab bar is a one-handed, thumb-reach phone pattern;
   a desktop browser has neither a thumb nor a home indicator to clear, so it gets a horizontal nav
   in the app's own top chrome instead of the same bar stretched across a 1920px window.
5. **The toast queue and its renderer live in `@sethu/ui-web` now — `lib/toast.ts` is the one piece
   that stays here.** `lib/toast/toastStore.ts` (the zustand store) and `components/states/
   Toaster.tsx` (the renderer) were near-identical copies of apps/provider's own; both were promoted
   to `@sethu/ui-web`'s `queueToast()`/`<Toaster>` (Task 17) once a second app carried the same code.
   `lib/toast.ts` is what is left: it resolves an `ApiErrorCode` to translated text (via
   `@sethu/i18n`'s non-hook `translate()`, since the package must never import `@sethu/i18n` itself)
   and calls `queueToast({ title, tone })`. `components/states/Toaster.tsx` is now a thin wrapper
   supplying `dismissLabel` (translated, from a hook — it renders inside the tree) and
   `bottomOffsetRem={5}`, this app's own positioning value (see `packages/ui-web/CLAUDE.md`).

## Native platform behaviour (Task 15)

- **Android's hardware back button.** `registerAndroidBackButton()` (`@sethu/core`) is called once,
  in `main.tsx`, alongside `stampPlatform()`. No screen in this app registers `useBackButton()` of
  its own yet — with nothing registered, a press falls through to the OS, which is the correct
  default here (no sheet in this app needs to intercept it today).
- **Status bar** — `useStatusBarSync("light")` in `App.tsx`, re-applied on resume.
- **Keyboard** — `configureNativeKeyboard()` in `main.tsx`; `capacitor.config.ts` sets
  `Keyboard.resize: KeyboardResize.Native` so the sign-in phone/OTP fields are not covered on a small
  Android handset.
- **No haptics here.** The three moments that earn one (OTP accepted, going online, job completed)
  are all `apps/provider`-specific — see `packages/core/src/native/haptics.ts`.

## Push notifications — a CONVENIENCE, never a gate (unlike apps/provider)

`src/features/push/` registers this device for push and offers a soft, dismissible opt-in on the
live-booking screen — never a blocking screen, never a route guard. A customer books, watches the
live screen, and gets SMS regardless of what they decide about notifications; push only ever ADDS a
channel. The channel-selection rule itself (push when the customer has a device that accepts it, SMS
otherwise, never both) lives entirely in the backend (`internal/notifications`'s `Notify`) — this app
only ever registers a device, it never decides how a given event reaches the customer. See
`src/features/push/CLAUDE.md` for the full contrast with `apps/provider`'s hard gate, including why
`push.api.ts` and the native listener hook are duplicated rather than shared.

## No mock transport, deliberately

The console has `useMocks` because it was built before its endpoints existed; this app is built
against endpoints that do. A mock branch would mean every screen carrying two data paths, only one of
which a customer ever runs — and the mock is the one that always works, so it is the one that hides
breakage. Storybook covers the visual states from fixtures, with no transport at all.

## Storybook is the design review surface

`.storybook/main.ts` **must** repeat `define: { __APP_VERSION__ }` from `vite.config.ts` — Storybook
builds with its own Vite config, so without it every story that transitively imports `lib/env.ts`
dies at runtime on an undefined variable, which reads like a broken story rather than a missing flag.
`.storybook` is also in `tsconfig.json`'s `include`, because otherwise typecheck reports green while
the catalog is broken. Four decorators: a fresh QueryClient per story (a shared one leaks cache
between stories), MemoryRouter, the locale toolbar — which is how hi/te get reviewed at all — and a
390×844 frame whose height is fixed rather than min-height so chrome pushed off-screen by overflowing
content is visible instead of hidden. That frame is overridable per story via `parameters.frame`
(`{ width, height }`) — how a responsive layout gets reviewed at a desktop breakpoint without moving
every other story's canvas; a story that omits it keeps the 390×844 default.

## Rules

Business logic: none yet — shell only. Every route resolves to a PendingScreen that says plainly it is not built, rendered inside the real chrome so the frame is exercised now and each feature replaces one entry in App.tsx's table. Features land under src/features/ per ENGINEERING-STANDARDS.md Part 1.
Dependencies: @sethu/{api-client,core,domain,i18n,tokens,ui-web}, react-router, @tanstack/react-query, zustand, lucide-react, @capacitor/* — now including @capacitor/app, @capacitor/keyboard, @capacitor/status-bar (Task 15, all consumed through @sethu/core's src/native/, not imported directly here except @capacitor/keyboard's KeyboardResize enum in capacitor.config.ts). The platform stamp comes from @sethu/core (it moved out of apps/admin when this app needed it too).
Boundaries: never import from apps/provider|admin|landing; no raw fetch (generated client only); no hardcoded text/visual values; server state only in TanStack Query.
Impacted modules: the customer web deploy and both customer store apps ship from this tree.
