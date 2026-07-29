# apps/admin/src/pages

Scope: Route targets. One default-exported component per route in `routes/routes.constants.ts`.

Purpose: Pages WIRE, they do not implement — read route params, compose feature components, choose the desktop or mobile variant.

Contents: one file per route (see `routes/AppRoutes.tsx` for the mapping).

The undrawn sections (Services, Pricing, Reports, Platform settings) compose `ComingSoonState` — a placeholder still gets the standard shell chrome and never dead-ends.

`CustomerLookup`, `CustomerProfile` and `Analytics` are ordinary route targets again: their endpoints are real (`internal/customerops`, `internal/ops/analytics.go`), so they simply pick a shell and mount the feature.

`Tickets` and `TicketDetail` still branch on `lib/env`'s `TICKETS_BACKED`: on the mock branch they mount the real feature, otherwise `layouts/PageFrame` + `ComingSoonState` with an interim path to where the same answer lives today. The branch is a build-time constant, so a mocks-off bundle ships only the placeholder. This is a data-honesty gate, not a layout choice — no ticket table, service or intake flow exists anywhere and `/ops/tickets*` answers 501, so the alternative is an invented queue whose Reply reports that a real customer was answered. The nav entries are gated from the same flag through `layouts/navigation.gating`, so a route and the rows pointing at it can never disagree.

Business logic: none. If a page grows logic, it belongs in the feature's `use<Screen>()` hook.

Dependencies: `../features/*`, `../layouts`, `../components`.

Boundaries: pages never call the API client directly and never import a `*.mock.ts` — they go through a feature's query or mutation hook. Keep every page thin; the 150-line cap should never be close.

Impacted modules: `routes/AppRoutes.tsx` imports every file here lazily.
