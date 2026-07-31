import { useEffect } from "react";
import { App } from "@capacitor/app";
import { StatusBar, Style } from "@capacitor/status-bar";
import { webColor } from "@sethu/tokens";

import { currentPlatform } from "../platform";

/** Which app-bar theme the status bar should match. There is no dark surface in the product today —
 *  every screen's `AppBar` sits on `webColor.surface` — but the type stays two-valued so a future
 *  dark screen (or a dark-mode toggle) is a call site change, not a new function. */
export type StatusBarTheme = "light" | "dark";

/**
 * Tints the native status bar to match the app bar underneath it, with icon contrast that follows —
 * light icons over a dark bar, dark icons over a light one. Never hardcodes a colour: the Android
 * background tint comes from `@sethu/tokens`, the same values `AppBar` itself renders with, so the
 * two can never drift apart the way two independently-chosen hexes would.
 *
 * A no-op on web (there is no status bar to tint) and best-effort on native — a missing/unsupported
 * status-bar bridge must never block the screen it was meant to decorate.
 */
export async function syncStatusBar(theme: StatusBarTheme): Promise<void> {
  const platform = currentPlatform();
  if (platform === "web") return;

  try {
    // Capacitor's `Style.Dark` means "icons styled for a DARK background" (i.e. light icons), and
    // `Style.Light` the reverse — the same word describes the bar's background in this function's
    // own `theme` parameter, so the mapping is the identity, not an inversion.
    await StatusBar.setStyle({ style: theme === "dark" ? Style.Dark : Style.Light });

    // iOS has no settable background colour for the status bar (it always shows the app's own
    // content through a translucent bar) — only Android's plugin implementation honours this call.
    if (platform === "android") {
      await StatusBar.setBackgroundColor({
        color: theme === "dark" ? webColor.ink : webColor.surface,
      });
    }
  } catch {
    // Best-effort. See the function comment above.
  }
}

/**
 * Applies `syncStatusBar(theme)` on mount, and again every time the app resumes — the OS resets the
 * status bar's style/colour on its own schedule (observed after backgrounding on Android), so a value
 * set once at boot silently stops being true.
 */
export function useStatusBarSync(theme: StatusBarTheme): void {
  useEffect(() => {
    void syncStatusBar(theme);

    if (currentPlatform() === "web") return undefined;

    let removeListener: (() => void) | undefined;
    let cancelled = false;
    void App.addListener("resume", () => void syncStatusBar(theme)).then((handle) => {
      if (cancelled) {
        void handle.remove();
        return;
      }
      removeListener = () => void handle.remove();
    });
    return () => {
      cancelled = true;
      removeListener?.();
    };
  }, [theme]);
}
