# packages/core (@sethu/core)

Scope: Cross-app client-state kernel — session store, preferences store, the persistence StorageAdapter, and the runtime-platform stamp.
Purpose: One session/token lifecycle for all apps: zustand stores + saveToken/loadToken/deleteToken behind a pluggable adapter (localStorage default; Capacitor secure adapter later via setStorageAdapter at app boot).
Contents: src/session/{store,storage}.ts, src/preferences/store.ts, src/platform.ts, src/index.ts.

`platform.ts` resolves the runtime surface (ios / android / web) and stamps it on
`<html data-platform>` before first paint, so CSS can give each platform its native chrome from one
component and the E2E/Storybook surfaces (both "web") keep the neutral bar visual tests assert
against. It moved here from apps/admin when the customer app needed the same stamp — a second copy
would drift the moment one app learned about a new platform.
Business logic: session status transitions; preference persistence.
Dependencies: zustand; react and @capacitor/core (peers — @capacitor/core only for platform.ts, which every consuming app already installs).
Boundaries: no DOM-lib types (structural globalThis access); apps never call localStorage directly for tokens/preferences — always through this package; no server state here (that's TanStack Query).
Impacted modules: auth/session behaviour in all three SPAs; the future native secure-storage bridge plugs in here.
