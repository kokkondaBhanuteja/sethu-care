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

## The success-green fix (2026-08-02) — one canonical green, chosen and verified, not eyeballed

A CVD accessibility review of the admin console (the one screen an operator scans all day) measured
the teal rebrand's `primary` (hue **175°**) against the admin ops queue's rendered "success" green
(hue **149°**) — only **26°** apart, on the blue-green/green axis that is hardest to distinguish
under red-green colour-vision deficiency, at near-identical saturation (0.77 vs 0.82) and lightness
(0.26 vs 0.30).

**Root cause**: two independent greens existed for one concept. `primitives.ts`'s `tertiary`
(`#15803d`, hue 142.4°) was already the RN/semantic-layer's `statusSuccess`, but `web.ts`'s
`webTone.success` and `webTone.tintGreen` each hardcoded their OWN, separately hand-picked literal
(`#0e8a4a`, hue 149°) instead of reusing it — and that literal had drifted to the worse of the two:
closer to teal, AND only 4.42:1 white-text contrast (already failing the 4.5:1 AA floor for text
under 24px, before the rebrand ever collided with it). `apps/admin/src/index.css` then hardcoded
its OWN copy of that same drifted value (`--color-success: #0e8a4a`) rather than reading the
generated token, so it couldn't have self-corrected even once web.ts was fixed.

**The fix**: `web.ts`'s `webTone.success`/`webTone.tintGreen` now read `brand.tertiary` /
`brand.tertiaryContainer` / `brand.tertiaryFixed` directly — no new hex, one canonical green shared
by web and RN. `apps/admin/src/index.css`'s `--color-success`/`--color-bg-success` now alias the
regenerated `--color-success-fg`/`--color-success-bg` instead of a local literal, so admin can never
drift from this file again. **Do not add a second success-green literal anywhere** — every consumer
resolves to `primitives.ts`'s `tertiary`.

**Why `tertiary`'s existing value, not a newly invented hue** — verified with a grid search, not a
guess: using the Machado/Oliveira/Fernandes (2009) 100%-severity protanopia/deuteranopia matrices
(applied in linearised sRGB) to simulate colour-blind vision, a search over hue (90–165°) x
saturation (45–90%) at a lightness fixed to hold 4.5:1 white-text contrast found that maximising
separation from BOTH `primary` (teal, 175°) and `warning` (amber, 35°) under CVD simulation peaks in
a plateau around hue 135–145° — pushing further toward pure green closes the gap to warning exactly
as fast as it opens the gap to teal, so hue distance from teal ALONE is not a valid optimisation
target (a real risk this review called out explicitly: fixing the teal collision by creating an
amber collision). `tertiary` (`#15803d`, hue 142.4°, saturation 72%) already sits inside that
plateau — reusing it beat every hand-tried alternative (Tailwind green-600, emerald-700, lime-600/700,
several desaturated "forest" greens), so no primitive value changed, only which file is allowed to
define it.

**Verified figures** (before → after):
- Hue separation from `primary`: 26° → **32.9°**.
- White-text contrast (WCAG 2.2, 4.5:1 floor for text <24px): 4.42:1 (**failing**) → **5.02:1**
  (passing, with margin).
- CVD-simulated RGB distance, success vs. primary: protanopia 50.9 → **57.5**, deuteranopia
  58.5 → **58.5** (unchanged, already adequate).
- CVD-simulated RGB distance, success vs. `warning` (amber): protanopia 70.6 → **55.4**,
  deuteranopia 77.5 → **70.1** — both still at or above the 56.3 / 41.0 separation measured between
  `warning` and `danger` (a pair nobody has ever flagged as confusable), so the fix does not trade
  one collision for another.
- CVD-simulated RGB distance, success vs. `danger` (red): protanopia 60.6, deuteranopia 49.7 — both
  clear of the same reference bar.

This changes `--color-success-*`/`--color-tint-green-*` for **all three apps** (they share
`tokens.css`) — `apps/customer` and `apps/provider` render success confirmations slightly darker/
more forest-green than before; both were re-checked and read correctly (booking-confirmed states,
completed-job states) at the new contrast, which is strictly better than the old value's.
