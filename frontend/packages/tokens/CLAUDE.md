# packages/tokens (@sethu/tokens)

Scope: Framework-agnostic design tokens (TS values) + the generators that turn them into the
global web CSS and the Tailwind/NativeWind preset. No components, no React.
Purpose: `src/primitives.ts` (the brand colour ramp, spacing, radius, type scale) is THE single
source of truth for every visual value — everything else is generated from it, never hand-edited:
`src/generate-css.ts` emits `packages/ui-web/src/styles/tokens.css` (Tailwind v4 `@theme`, driven by
`src/web.ts`, which itself imports from primitives.ts); `src/generate-tailwind-preset.ts` emits
`tailwind-preset.js` (driven directly by primitives.ts) for consumers that take a JS preset instead
of the CSS `@theme`. **A brand change is an edit to `primitives.ts` and nothing else** — regenerate
both outputs and every downstream surface (CSS variables, Tailwind utilities, both semantic themes)
updates. `src/semantic.ts` is role-based ALIASES over primitives only — no hex literals; if a role
needs a value with no existing primitive, add the primitive to primitives.ts (reusing an existing
value, never inventing one) rather than hardcoding it in semantic.ts.
Contents: src/primitives.ts (brand ramp — THE source), src/semantic.ts (RN-era roles, alias-only),
**src/web.ts (web language)**, src/generate-css.ts, src/generate-tailwind-preset.ts, src/index.ts
(barrel).
Business logic: none — values + two pure emitters.
Dependencies: none at runtime (generators use node:fs + prettier for output formatting; run via
`node --experimental-strip-types`).
Boundaries: never import frameworks; token additions carry a one-line provenance comment; **never
hand-edit the generated `tokens.css` or `tailwind-preset.js`** — change primitives.ts (or web.ts for
web-only values) and run `pnpm --filter @sethu/tokens run generate` (runs both generators; CI
drift-guards via `pnpm --filter @sethu/tokens run check:generated`, or the individual
`check:css` / `check:tailwind-preset`).
Impacted modules: every surface at once — a primitives.ts change restyles admin, customer, provider,
landing, and any RN/NativeWind consumer of tailwind-preset.js on regeneration.
