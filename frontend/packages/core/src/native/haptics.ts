import { Haptics, ImpactStyle, NotificationType } from "@capacitor/haptics";

import { currentPlatform } from "../platform";

/**
 * The only three moments in either app that earn a haptic. Deliberately not "every tap" — buzzing on
 * ordinary navigation is what makes an app feel cheap rather than native, and it is the reason
 * Android users disable system haptics entirely. Adding a fourth caller here needs the same bar the
 * first three cleared: a moment the technician would notice was MISSING.
 *
 * - `"light"` — going online (a frequent, low-stakes toggle; a firm confirmation would overstate it).
 * - `"success"` — an OTP accepted, or a job completed (the two moments actually worth confirming).
 * - `"warning"` — reserved for a future genuinely adverse confirmation; nothing calls it yet.
 */
export type HapticFeedbackKind = "light" | "success" | "warning";

/**
 * Fires the native haptic for `kind`. A no-op on web (there is no system haptic to ask for, and
 * `@capacitor/haptics`'s web implementation would otherwise fall back to `navigator.vibrate`, which
 * reads as a mistake in a browser tab rather than an app) and best-effort on native: a missing or
 * unsupported haptics engine must never break the calling flow, so a thrown plugin call is swallowed
 * rather than surfaced.
 */
export async function tapFeedback(kind: HapticFeedbackKind): Promise<void> {
  if (currentPlatform() === "web") return;

  try {
    if (kind === "light") {
      await Haptics.impact({ style: ImpactStyle.Light });
      return;
    }
    if (kind === "success") {
      await Haptics.notification({ type: NotificationType.Success });
      return;
    }
    await Haptics.notification({ type: NotificationType.Warning });
  } catch {
    // Best-effort. See the function comment above.
  }
}
