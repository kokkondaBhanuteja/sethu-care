import { Keyboard, KeyboardResize } from "@capacitor/keyboard";

import { currentPlatform } from "../platform";

/**
 * Boot-time keyboard configuration for the two apps whose sign-in/OTP/phone fields sit low on a
 * small handset. The primary fix is declarative — `resize: "native"` in each app's
 * `capacitor.config.ts` — so the OS reflows the WebView around the keyboard instead of covering the
 * focused field; this call is the defensive second half, applying the same resize mode at runtime
 * for a WebView that only reads the config value at cold start and not on every relaunch, and hiding
 * Android's keyboard accessory bar (the "Done"/next strip), which duplicates the on-screen keyboard's
 * own affordances and reads as a stray browser chrome in a native-feeling app.
 *
 * Call ONCE, at boot, alongside `stampPlatform()`. A no-op on web and on iOS (the accessory bar is an
 * Android-only WebView behaviour); best-effort on Android — a missing/unsupported keyboard bridge
 * must never block the app from starting.
 */
export async function configureNativeKeyboard(): Promise<void> {
  if (currentPlatform() !== "android") return;

  try {
    await Keyboard.setResizeMode({ mode: KeyboardResize.Native });
    await Keyboard.setAccessoryBarVisible({ isVisible: false });
  } catch {
    // Best-effort. See the function comment above.
  }
}
