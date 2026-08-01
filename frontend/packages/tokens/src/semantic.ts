// Semantic tokens — role-based aliases over the primitives. Components consume ONLY these, so a
// rebrand or a dark-mode tweak is a change here, never in a component.
//
// The design (DESIGN.md) specifies the LIGHT palette exactly; dark mode is described qualitatively
// ("charcoal depth, glass"). The dark theme below is a provisional mapping over the same primitive
// ramp (using the inverse-* tokens) — good enough to build against, to be tightened once dark
// values are finalised. Both themes expose the SAME keys, which is what lets the app switch freely.

import { color } from "./primitives";

export interface SemanticColors {
  background: string;
  surface: string;
  surfaceElevated: string;
  surfaceSunken: string;
  textPrimary: string;
  textMuted: string;
  textInverse: string;
  actionPrimary: string;
  onActionPrimary: string;
  actionSecondary: string;
  onActionSecondary: string;
  border: string;
  borderStrong: string;
  statusSuccess: string;
  statusWarning: string;
  statusError: string;
  statusInfo: string;
  overlay: string;
}

export const lightColors: SemanticColors = {
  background: color.background,
  surface: color.surfaceContainerLowest,
  surfaceElevated: color.surfaceContainer,
  surfaceSunken: color.surfaceContainerHigh,
  textPrimary: color.onSurface,
  textMuted: color.onSurfaceVariant,
  textInverse: color.inverseOnSurface,
  actionPrimary: color.primary,
  onActionPrimary: color.onPrimary,
  actionSecondary: color.secondary,
  onActionSecondary: color.onSecondary,
  border: color.outlineVariant,
  borderStrong: color.outline,
  statusSuccess: color.tertiary,
  statusWarning: color.warning,
  statusError: color.error,
  // Deliberately NOT color.primary: since the 2026-08-01 teal rebrand, primary is the brand action
  // colour, and "information" is a separate status role that keeps the retired blue (see
  // primitives.ts's `info`/`infoFixedDim` comment). Coupling this to primary again would silently
  // turn every "info" indicator teal the next time the brand colour moves.
  statusInfo: color.info,
  overlay: "rgba(15, 23, 42, 0.5)",
};

export const darkColors: SemanticColors = {
  background: color.onSurface,
  surface: color.inverseSurface,
  surfaceElevated: color.inverseSurfaceElevated,
  surfaceSunken: color.inverseSurfaceSunken,
  textPrimary: color.inverseOnSurface,
  textMuted: color.outline,
  textInverse: color.onSurface,
  actionPrimary: color.primaryFixedDim,
  onActionPrimary: color.onPrimaryFixed,
  actionSecondary: color.secondaryFixedDim,
  onActionSecondary: color.onSecondaryFixed,
  border: color.inverseSurfaceElevated,
  borderStrong: color.outline,
  statusSuccess: color.successFixedDim,
  statusWarning: color.warningFixedDim,
  statusError: color.errorFixedDim,
  statusInfo: color.infoFixedDim, // see the light-theme statusInfo comment — info stays decoupled
  // from the brand's primaryFixedDim on purpose.
  overlay: "rgba(0, 0, 0, 0.6)",
};

export type ThemeName = "light" | "dark";

export const themes: Record<ThemeName, SemanticColors> = {
  light: lightColors,
  dark: darkColors,
};
