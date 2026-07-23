import { Capacitor, registerPlugin, type PluginListenerHandle } from "@capacitor/core";

/** One native tab. `icon` is an SF Symbol name — iOS renders it in the real UITabBar. */
export interface NativeTab {
  id: string;
  title: string;
  icon: string;
  badge?: string;
}

/**
 * The native UITabBar bridge (implemented in ios/App/App/AppDelegate.swift). It exists ONLY in the
 * iOS WebView build, where iOS 26 draws the bar with genuine Liquid Glass — a material CSS cannot
 * reach. Everywhere else (Android, browser, E2E) the plugin is absent and the web tab bar renders.
 */
export interface NativeTabBarPlugin {
  configure(options: { tabs: NativeTab[]; activeId?: string }): Promise<void>;
  setActiveTab(options: { id: string }): Promise<void>;
  setBadge(options: { id: string; value: string }): Promise<void>;
  show(): Promise<void>;
  hide(): Promise<void>;
  addListener(
    eventName: "tabSelected",
    handler: (event: { id: string }) => void,
  ): Promise<PluginListenerHandle>;
}

export const nativeTabBar = registerPlugin<NativeTabBarPlugin>("NativeTabBar");

/** True only inside the iOS native app, where the plugin is registered. */
export function isNativeTabBarAvailable(): boolean {
  return Capacitor.getPlatform() === "ios" && Capacitor.isPluginAvailable("NativeTabBar");
}
