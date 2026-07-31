# packages/core (@sethu/core)

Scope: Cross-app client-state kernel — session store, preferences store, the persistence StorageAdapter, the runtime-platform stamp, and native-platform behaviour (back button, haptics, status bar, keyboard).
Purpose: One session/token lifecycle for all apps: zustand stores + saveToken/loadToken/deleteToken behind a pluggable adapter (localStorage default; Capacitor secure adapter later via setStorageAdapter at app boot).
Contents: src/session/{store,storage}.ts, src/preferences/store.ts, src/platform.ts, src/native/ (see its own CLAUDE.md), src/index.ts.

`platform.ts` resolves the runtime surface (ios / android / web) and stamps it on
`<html data-platform>` before first paint, so CSS can give each platform its native chrome from one
component and the E2E/Storybook surfaces (both "web") keep the neutral bar visual tests assert
against. It moved here from apps/admin when the customer app needed the same stamp — a second copy
would drift the moment one app learned about a new platform.
Business logic: session status transitions; preference persistence; native back-button routing, the three haptic moments, status-bar tint, boot-time keyboard config (`src/native/`).
Dependencies: zustand, @capacitor/app, @capacitor/haptics, @capacitor/keyboard, @capacitor/status-bar, @sethu/tokens; react and @capacitor/core (peers — @capacitor/core only for platform.ts, which every consuming app already installs). The four Capacitor plugin dependencies are safe here specifically because **every current consumer of this package is already a Capacitor app** (customer, provider, admin all ship `ios/`/`android/` projects and depend on `@capacitor/core` directly) — `apps/landing` (the one non-Capacitor surface in this workspace) does not import `@sethu/core` at all, so this package staying importable by every app that DOES import it holds. If a future non-Capacitor consumer needs anything from this package, the native-only pieces move to `packages/ui-web` or a new package before that consumer is added — not the other way around.
Boundaries: no DOM-lib types (structural globalThis access); apps never call localStorage directly for tokens/preferences — always through this package; no server state here (that's TanStack Query); `src/native/` never imports `@sethu/i18n`.
Impacted modules: auth/session behaviour in all three SPAs; the future native secure-storage bridge plugs in here; `src/native/` is consumed by all three apps' `main.tsx`/`App.tsx` and by `apps/provider`'s auth/availability/job/job-sheet features — see `src/native/CLAUDE.md`.
