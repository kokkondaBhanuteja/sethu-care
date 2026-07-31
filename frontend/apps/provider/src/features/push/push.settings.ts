import { App } from "@capacitor/app";
import { currentPlatform } from "@sethu/core";

/**
 * Deep-links to this app's own OS Settings page — the ONLY remaining route once a technician has
 * denied the notification prompt. iOS never re-shows a declined system prompt in-app; Android
 * behaves the same once "don't ask again" has been chosen. There is nothing left for this app to
 * trigger itself.
 *
 * `@capacitor/app` has no "open settings" call of its own — it is used here only for `getInfo()`,
 * whose `id` (the bundle/package identifier) is what lets the Android branch target THIS app's own
 * details page rather than the general Settings root, where a technician would have to find the app
 * themselves. Both branches hand off to the OS via `window.open(..., "_system")` rather than adding
 * a second native plugin (e.g. a community "native settings" plugin) for a single URL each:
 *   - iOS: the `app-settings:` URL scheme, resolved by the OS.
 *   - Android: an `intent:` URI targeting `ACTION_APPLICATION_DETAILS_SETTINGS` for this package,
 *     which Android's WebView resolves without a plugin.
 *
 * On web there is no OS settings surface to deep-link to, and `usePushPermission` never reports
 * "denied" there (see its own comment) — so this branch is unreachable from the web build and exists
 * only so a native platform check has a definite fallthrough rather than an implicit undefined case.
 */
export async function openAppSettings(): Promise<void> {
  const platform = currentPlatform();

  if (platform === "ios") {
    window.open("app-settings:", "_system");
    return;
  }

  if (platform === "android") {
    const info = await App.getInfo();
    window.open(
      `intent:#Intent;action=android.settings.APPLICATION_DETAILS_SETTINGS;data=package:${info.id};end`,
      "_system",
    );
  }
}
