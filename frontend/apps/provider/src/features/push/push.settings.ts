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
 * On web, `usePushPermission` CAN report "denied" (it reads the browser's real `Notification`
 * permission — see its own comment), so this function's web branch is reachable, unlike before.
 * There is still no deep link to write for it: browsers do not let a page re-trigger a declined
 * Notification prompt, and there is no cross-browser URL for "this site's permission panel"
 * (Chrome, Firefox and Safari each expose that differently, if at all, and none from a page origin).
 * `platform === "web"` therefore falls through this function as a deliberate no-op — a KNOWN GAP,
 * not an oversight: `PushRequiredScreen`'s "Open Settings" button does nothing on web today. Fixing
 * it means per-browser instructional copy, not a deep link, and is out of scope here.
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
