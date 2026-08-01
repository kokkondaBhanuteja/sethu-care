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

## The teal rebrand (2026-08-01) — the two-step split, and why it must never collapse

The brand primary moved from blue (`#1d4ed8`) to a **two-step teal**:

- `color.primary` = **`#0f766e`** (teal-700) — the ACTION colour: primary buttons, links, active
  states, prices. White-on-primary measures **5.5:1**, clearing WCAG AA (4.5:1) for text under 24px.
- `color.secondary` = **`#0d9488`** (teal-600, unchanged from the prior brand) — DEMOTED to a
  container/tint role only: subtle backgrounds, selected-state fills, badges. White-on-secondary
  measures only **3.7:1** and FAILS AA for text under 24px, so `onSecondary` (white) must never back
  a small text label on a solid `secondary` fill; dark ink (`onSurface`, 4.8:1) is the safe fallback
  if that's ever needed.

**That contrast gap (5.5:1 vs 3.7:1) is the entire reason this stays two teals instead of one.**
Collapsing them back to a single teal — "simplifying" `secondary` to equal `primary`, or vice versa —
reintroduces an AA failure wherever secondary's container role gets treated as an action colour. If
you are tempted to merge them, don't; add contrast headroom to a *new* token instead.

The retired blue (`#1d4ed8`) was not deleted — it survives as `color.info` / `color.infoFixedDim`,
the dedicated "information" status colour (a common convention, orthogonal to brand). `semantic.ts`'s
`statusInfo` deliberately points at `color.info`, not `color.primary` — coupling "informational" to
the brand action colour is exactly the kind of link that breaks silently on the next rebrand.

**Known orphaned-colour risks fixed in this change** (all were hardcoded literals or mismatched role
pairings tracking the OLD blue, found by grepping for hex literals / `blue-`/`indigo-`/`sky-`
utilities across `ui-web` + the three apps): `web.ts`'s `ring` (focus ring — was `#93c5fd`, only
1.8:1 on white, already failing AA before this change; now `brand.secondary`, 3.7:1) and
`primaryHover` (was a hand-picked `#1741b8`; now reuses `brand.onSecondaryContainer`, teal-800);
`StatusPill`'s `brand` tone (was `bg-info-bg text-primary` — a blue tint under teal text; now a
dedicated `webTone.brand`); `apps/admin/src/index.css`'s `--color-tint-selected` (was a raw
`#e8f1ff` blue literal backing the Android tab bar's selected-state pill; now aliases the generated
`--color-brand-bg`); and `apps/landing/components/Hero.tsx`'s react-three-fiber material colour
(the one place on that page a CSS token utility can't reach — now reads `color.primary` from this
package directly instead of a hardcoded hex).

If you touch `primary`/`secondary` again: regenerate, then re-check the pairings above — a rebrand
that only looks at the swatches and skips the ring/hover/selected states is how this keeps happening.
