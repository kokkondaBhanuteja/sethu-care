// Primitive tokens — the "Teal Harbour" rebrand (2026-08-01, superseding "Blue Harbour"): a
// two-step teal primary + teal-container secondary on white surfaces with near-black text, tuned
// for WCAG AA contrast at all ages. No gradients. These carry NO meaning on their own; the semantic
// layer (semantic.ts) assigns them roles. THIS FILE IS THE SINGLE SOURCE OF TRUTH: tailwind-preset.js
// and ui-web's tokens.css are both GENERATED from these values (`pnpm --filter @sethu/tokens run
// generate` — see generate-css.ts and generate-tailwind-preset.ts). Change a value here, regenerate,
// and every downstream surface — CSS variables, Tailwind utilities, both semantic themes — updates
// with no other file edited.
//
// THE TWO-STEP TEAL SPLIT — do not collapse this back into one teal:
//   - `primary` #0f766e (teal-700) is the ACTION colour: primary buttons, links, active states,
//     prices. White-on-primary measures 5.5:1 — passes WCAG AA (4.5:1) for text under 24px.
//   - `secondary` #0d9488 (teal-600, unchanged from the prior brand) is DEMOTED to a
//     container/tint role only: subtle backgrounds, selected-state fills, badges. White-on-secondary
//     measures only 3.7:1 — it FAILS AA for text under 24px, so `onSecondary` (white) must never
//     back a small text label; dark ink (`onSurface`, 4.8:1) is the safe fallback if a caller ever
//     needs text drawn on a solid `secondary` fill. This contrast gap is the entire reason the ramp
//     keeps two teals instead of one — see packages/tokens/CLAUDE.md for the full record.
//   - The retired blue primary (#1d4ed8, "Blue Harbour") survives ONLY as the dedicated
//     `info`/`infoFixedDim` status colour below (the common "information" convention) — it carries
//     no brand meaning any more and must never be reintroduced as an action/hover/selected colour.

/** Material-3-style colour ramp. Names are the M3 roles (surface tiers, on-* pairs, fixed). */
export const color = {
  // Deep teal — teal-700 through the ramp. See the file-header note: primary is the ACTION colour,
  // never demoted to a tint (that is secondary's job).
  primary: "#0f766e",
  onPrimary: "#ffffff",
  primaryContainer: "#f0fdfa", // teal-50 — deliberately paler than secondaryContainer (teal-100) so
  // the two containers stay visually distinct even though both are teal.
  onPrimaryContainer: "#134e4a", // teal-900 — 9.1:1 on primaryContainer.
  primaryFixed: "#2dd4bf", // teal-400
  primaryFixedDim: "#14b8a6", // teal-500
  onPrimaryFixed: "#042f2e", // teal-950 — 5.8:1 on primaryFixedDim, 7.8:1 on primaryFixed.
  onPrimaryFixedVariant: "#042f2e", // same near-black ink as onPrimaryFixed: primaryFixedDim (teal-
  // 500) is darker than secondaryFixedDim (teal-300), so the lighter "variant" ink secondary uses
  // (teal-800) would only clear 3.8:1 here — under the 4.5:1 text floor. Reusing teal-950 keeps
  // every primary-fixed pairing at >=5.8:1 instead of introducing a marginal one.
  inversePrimary: "#14b8a6", // teal-500 (= primaryFixedDim) — 5.9:1 on inverseSurface.
  surfaceTint: "#0f766e", // = primary

  secondary: "#0d9488",
  onSecondary: "#ffffff",
  secondaryContainer: "#ccfbf1",
  onSecondaryContainer: "#115e59",
  secondaryFixed: "#99f6e4",
  secondaryFixedDim: "#5eead4",
  onSecondaryFixed: "#042f2e",
  onSecondaryFixedVariant: "#115e59",

  // `tertiary` is the ONE canonical "success" green, shared by every consumer: semantic.ts's
  // `statusSuccess` (RN) and web.ts's `webTone.success`/`webTone.tintGreen` (2026-08-02 fix — both
  // used to hardcode an independently-chosen #0e8a4a instead of reusing this value, and that
  // duplicate had drifted to a worse spot: hue 149°, only 26° from the teal `primary` at 175° — the
  // blue-green/green axis that is hardest to tell apart under red-green colour-vision deficiency —
  // on the admin ops queue, the one screen an operator scans all day. Do not add a second green
  // literal anywhere else; every "success" consumer must resolve to THIS value.
  //
  // Verified, not eyeballed (Machado/Oliveira/Fernandes 2009 100%-severity dichromacy matrices,
  // applied in linearised sRGB — see the 2026-08-02 review's search over hue x saturation at fixed
  // 4.5:1-contrast lightness): #15803d sits at hue 142.4°, 32.9° from primary teal (up from 26°) —
  // and a full grid search confirmed this is close to the joint optimum for "far from teal AND far
  // from the warning amber (35°)"; pushing the hue further toward pure green closes the gap to
  // warning just as fast as it opens the gap to teal. Under the CVD simulation, tertiary-vs-primary
  // separates by 57.5 (protanopia) / 58.5 (deuteranopia) in simulated RGB distance, and
  // tertiary-vs-warning by 55.4 / 70.1 — both at or above the 56.3 / 41.0 separation of
  // warning-vs-danger, a pair nobody has ever flagged as confusable. White-on-tertiary also clears
  // WCAG AA cleanly at 5.02:1 (the retired #0e8a4a only reached 4.42:1 — it was already failing the
  // 4.5:1 text floor before this fix).
  tertiary: "#15803d",
  onTertiary: "#ffffff",
  tertiaryContainer: "#dcfce7",
  onTertiaryContainer: "#166534",
  tertiaryFixed: "#bbf7d0",
  tertiaryFixedDim: "#86efac",
  onTertiaryFixed: "#052e16",
  onTertiaryFixedVariant: "#166534",

  error: "#dc2626",
  onError: "#ffffff",
  errorContainer: "#fee2e2",
  onErrorContainer: "#991b1b",

  background: "#ffffff",
  onBackground: "#0f172a",

  surface: "#ffffff",
  surfaceDim: "#e2e8f0",
  surfaceBright: "#ffffff",
  surfaceContainerLowest: "#ffffff",
  surfaceContainerLow: "#f8fafc",
  surfaceContainer: "#f1f5f9",
  surfaceContainerHigh: "#e2e8f0",
  surfaceContainerHighest: "#cbd5e1",
  onSurface: "#0f172a",
  onSurfaceVariant: "#475569",
  surfaceVariant: "#e2e8f0",
  inverseSurface: "#1e293b",
  inverseOnSurface: "#f1f5f9",

  outline: "#94a3b8",
  outlineVariant: "#e2e8f0",

  // Status extensions — the M3 ramp above has no dedicated "warning" role, and the dark theme's
  // status/surface tones don't line up with any existing Fixed/FixedDim value, so these are added
  // here rather than left as hex literals in semantic.ts (which must only alias primitives).
  warning: "#b45309",
  warningFixedDim: "#fbbf24",
  successFixedDim: "#4ade80",
  errorFixedDim: "#f87171",
  // The 2026-08-01 teal rebrand retired this exact hex as the brand primary. It survives here,
  // unchanged, as the dedicated "information" status colour (a common convention distinct from
  // success/warning/danger) — 6.7:1 on white. `infoFixedDim` is the dark-theme counterpart, following
  // the same "-400 tone of the same hue" pattern as warning/success/errorFixedDim above (7.0:1 on the
  // dark theme's background). Neither may be reused for an action, hover, selected or brand role.
  info: "#1d4ed8",
  infoFixedDim: "#60a5fa",
  inverseSurfaceElevated: "#334155",
  inverseSurfaceSunken: "#020617",
} as const;

/** 8px grid. `base` is the unit; the named steps match the design's spacing scale. */
export const space = {
  base: 4,
  xs: 8,
  sm: 16,
  md: 24,
  lg: 32,
  xl: 48,
  gutter: 24,
  mobileMargin: 20,
  containerMax: 1280,
} as const;

/** Corner radii (px). "Large radius geometry" — cards 24, buttons fully rounded. */
export const radius = {
  none: 0,
  sm: 4,
  DEFAULT: 4,
  md: 8,
  lg: 8,
  xl: 12,
  card: 24,
  full: 9999,
} as const;

// Inter, loaded via @expo-google-fonts/inter. On React Native each WEIGHT is its own family (font
// weight alone does not render bold), so we name the weighted families and use them per role.
export const fontFamily = {
  display: "Inter_800ExtraBold",
  heading: "Inter_700Bold",
  semibold: "Inter_600SemiBold",
  medium: "Inter_500Medium",
  body: "Inter_400Regular",
} as const;

/** Type scale: [fontSize px, { lineHeight, fontWeight, letterSpacing? }]. */
export const typography = {
  displayLg: {
    fontSize: 48,
    lineHeight: 1.1,
    fontWeight: "800",
    letterSpacing: -0.02,
    family: fontFamily.display,
  },
  displayLgMobile: {
    fontSize: 36,
    lineHeight: 1.2,
    fontWeight: "800",
    letterSpacing: -0.02,
    family: fontFamily.display,
  },
  headlineMd: {
    fontSize: 30,
    lineHeight: 1.3,
    fontWeight: "700",
    letterSpacing: -0.01,
    family: fontFamily.heading,
  },
  headlineSm: {
    fontSize: 24,
    lineHeight: 1.4,
    fontWeight: "700",
    letterSpacing: 0,
    family: fontFamily.heading,
  },
  bodyLg: {
    fontSize: 18,
    lineHeight: 1.6,
    fontWeight: "400",
    letterSpacing: 0,
    family: fontFamily.body,
  },
  bodyMd: {
    fontSize: 16,
    lineHeight: 1.5,
    fontWeight: "400",
    letterSpacing: 0,
    family: fontFamily.body,
  },
  labelMd: {
    fontSize: 14,
    lineHeight: 1.2,
    fontWeight: "600",
    letterSpacing: 0.05,
    family: fontFamily.semibold,
  },
  labelSm: {
    fontSize: 12,
    lineHeight: 1.2,
    fontWeight: "500",
    letterSpacing: 0,
    family: fontFamily.medium,
  },
} as const;

export type ColorToken = keyof typeof color;
export type SpaceToken = keyof typeof space;
export type RadiusToken = keyof typeof radius;
export type TypographyToken = keyof typeof typography;
