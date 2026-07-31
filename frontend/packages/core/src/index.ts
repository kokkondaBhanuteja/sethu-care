export { useSession, getSessionToken } from "./session/store";
export type { Role, SessionUser, SessionStatus } from "./session/store";
export { saveToken, loadToken, deleteToken, setStorageAdapter } from "./session/storage";
export type { StorageAdapter } from "./session/storage";
// Small non-secret values that must outlive a session and go through the same adapter as the
// token — a generated device id, an offline action queue. App code never touches localStorage.
export { savePreference, loadPreference } from "./session/storage";
export { usePreferences } from "./preferences/store";
// The runtime surface (ios / android / web), stamped on <html data-platform> at boot. Shared
// because every Capacitor app needs the same stamp before first paint, and a second copy would
// drift the moment one app learned about a new platform.
export { currentPlatform, stampPlatform, type Platform } from "./platform";
// Native platform behaviour — the Android back button, haptics, status bar, keyboard. See
// src/native/CLAUDE.md for exactly what each does and why it lives here rather than in an app.
export {
  createBackHandlerStack,
  useBackButton,
  registerAndroidBackButton,
  type BackButtonHandler,
  type BackHandlerStack,
} from "./native/useBackButton";
export { tapFeedback, type HapticFeedbackKind } from "./native/haptics";
export { syncStatusBar, useStatusBarSync, type StatusBarTheme } from "./native/statusBar";
export { configureNativeKeyboard } from "./native/keyboard";
