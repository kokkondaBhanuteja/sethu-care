// Web design tokens — the premium-ERP redesign language (approved Figma references: soft canvas,
// white rounded cards, icon chips, tinted status pills, airy tables). This is the SINGLE SOURCE for
// every visual value on the web surfaces: generate-css.ts turns this object into the Tailwind v4
// `@theme` file that @sethu/ui-web ships and every app imports. Change a value here → regenerate →
// every surface updates. No component ever hardcodes a colour, radius, shadow, or type size.

import { color as brand } from "./primitives.ts";

/** A tinted tone: pale background + saturated foreground + a border between them. The reference's
 *  status-pill / feature-card anatomy ("Paid Via Card", "Due in 3 days", the Get Started cards). */
export interface Tone {
  bg: string;
  fg: string;
  border: string;
}

export const webColor = {
  // Canvas & surfaces
  canvas: "#fafafa", // pure white page background (user direction 2026-07-23: no grey canvas) — cards separate by border + shadow, not fill
  surface: "#ffffff",
  inset: "#f3f4f6", // input wells, table header fills, hover fills
  insetHover: "#eceef0",

  // Ink
  ink: brand.onSurface, // #0f172a — headings, table values
  inkInverse: "#f4f6f7", // light-on-dark body text (the landing's dark canvas)
  muted: "#5a646e", // labels, secondary copy
  faint: "#8b959f", // hints, disabled, timestamps

  // Borders
  border: "#e6e8eb",
  borderStrong: "#d2d6db",

  // Brand — SETHU teal is the identity (2026-08-01 rebrand from blue; the reference's green is not
  // our brand). Deep teal `primary` carries actions; the brighter `secondary` teal is a
  // container/tint colour only (see primitives.ts's file-header note on the two-step split — its
  // white-on-secondary contrast fails AA, so secondary must never carry small white text).
  primary: brand.primary,
  // One step darker than primary (teal-800, reused from brand.onSecondaryContainer rather than a
  // hand-picked hex) — 7.6:1 with white text, comfortably clear of the old value's blue.
  primaryHover: brand.onSecondaryContainer,
  onPrimary: brand.onPrimary,
  secondary: brand.secondary, // brand teal — sparing accents, never competes with primary
  onSecondary: brand.onSecondary,
  link: brand.primary, // the table's "View / View & Edit" action colour

  // Focus ring — brand.secondary (3.7:1 on white/canvas/inset, clears the 3:1 UI-element floor).
  // The prior blue value (#93c5fd) only reached 1.8:1 against white — already failing AA before this
  // rebrand — so this is a real fix, not just a recolour. Deliberately NOT brand.primary: a ring the
  // same colour as a primary button's own fill would be nearly invisible around it.
  ring: brand.secondary,
} as const;

/** Status + severity tones. Success/warning/danger also carry the reference's due-date countdown
 *  semantics: paid=success, due-soon=warning, overdue/critical=danger. */
export const webTone = {
  // `success` used to carry its OWN, independently hand-picked green (#0e8a4a, hue 149°) instead of
  // reusing `brand.tertiary` (primitives.ts's designated success/RN-status green, hue 142°) — the
  // 2026-08-02 CVD accessibility review found the two had drifted apart, and #0e8a4a happened to be
  // the worse of the two: only 26° of hue from the new teal `primary` (175°) on the exact screen
  // (the ops queue) an operator scans all day, and only 4.42:1 white-text contrast (already FAILING
  // the 4.5:1 AA floor). Sourcing from `brand.tertiary` fixes both at once — see primitives.ts's
  // `tertiary` comment for the full hue-separation/contrast-under-CVD-simulation record. Do not
  // reintroduce a second, independent green literal here; if web ever needs a success shade
  // primitives.ts doesn't have, add it there.
  success: { bg: brand.tertiaryContainer, fg: brand.tertiary, border: brand.tertiaryFixed },
  warning: { bg: "#fdf4e3", fg: "#b76a00", border: "#f4dfb3" },
  danger: { bg: "#fdecea", fg: "#c4291c", border: "#f6cbc5" },
  // fg sources from the primitives' dedicated `info` status colour (the retired brand blue, kept on
  // purpose — see primitives.ts) rather than a duplicated literal, so the two never drift apart.
  info: { bg: "#e8f1ff", fg: brand.info, border: "#c8dcfa" },
  neutral: { bg: "#f1f3f5", fg: "#5a646e", border: "#e0e3e7" },
  // The brand-tinted tone: teal container bg + deep-teal fg (4.9:1) + a mid-teal border — for
  // badges/selected-state fills that must read as "brand", not "informational" (StatusPill's `brand`
  // tone, admin's `--tint-selected`). Previously these reused the `info` tone's blue tint, which is
  // exactly the kind of orphaned pairing a rebrand breaks: teal fg on a blue bg once info stayed
  // blue and primary turned teal. bg/border reuse the secondary (container-role) ramp on purpose —
  // that ramp's whole job is subtle tinted surfaces like this one.
  brand: { bg: brand.secondaryContainer, fg: brand.primary, border: brand.secondaryFixed },
  // Feature-card tints (the Get Started cards): softer than status tones, decorative.
  tintAmber: { bg: "#fdf6e5", fg: "#b76a00", border: "#f7e8c3" },
  // Was its own near-duplicate of the old `success` literal (same drift risk as above) — now the
  // identical `brand.tertiary` triple, so there is exactly one green in the system, not two that can
  // silently disagree.
  tintGreen: { bg: brand.tertiaryContainer, fg: brand.tertiary, border: brand.tertiaryFixed },
  tintPurple: { bg: "#f1edfd", fg: "#6d28d9", border: "#e0d7f8" },
  // Decorative only (not a brand or status colour) — fg reuses brand.info rather than duplicating
  // the same literal a second time.
  tintBlue: { bg: "#e8f1ff", fg: brand.info, border: "#d0e1fb" },
} as const satisfies Record<string, Tone>;

/** Corner radii (rem). Cards are the signature 1rem; controls sit a step below. */
export const webRadius = {
  sm: "0.375rem", // 6px — pills' inner elements, small chips
  md: "0.625rem", // 10px — buttons, inputs
  lg: "0.875rem", // 14px — panels, table wrappers
  card: "1rem", // 16px — the card silhouette
  full: "9999px",
} as const;

/** Elevation. Soft and barely-there at rest; one step up for overlays. */
export const webShadow = {
  card: "0 1px 2px rgb(16 24 40 / 0.04), 0 1px 3px rgb(16 24 40 / 0.06)",
  lifted: "0 4px 12px rgb(16 24 40 / 0.08), 0 2px 4px rgb(16 24 40 / 0.04)",
  overlay: "0 12px 32px rgb(16 24 40 / 0.14), 0 4px 8px rgb(16 24 40 / 0.06)",
} as const;

/** Type additions beyond Tailwind's default scale: the KPI number and the table header caption.
 *  [size, lineHeight] pairs, rem. */
export const webText = {
  kpi: ["2rem", "2.5rem"],
  kpiSm: ["1.5rem", "2rem"],
  tableHead: ["0.6875rem", "1rem"], // 11px UPPERCASE tracking-wide header row
} as const;

/** Vivid accent family — the reference's icon chips, chart series and celebratory moments.
 *  Solid fills carrying white glyphs (Figma #8's green/red/blue chips); use sparingly, one per
 *  card, never for body text. */
export const webAccent = {
  green: "#22c55e",
  red: "#f43f5e",
  blue: "#3b82f6",
  purple: "#8b5cf6",
  amber: "#f59e0b",
  teal: "#14b8a6",
} as const;

export type WebAccentToken = keyof typeof webAccent;
export type WebColorToken = keyof typeof webColor;
export type WebToneToken = keyof typeof webTone;
