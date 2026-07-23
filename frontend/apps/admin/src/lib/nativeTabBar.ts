import { Capacitor, registerPlugin, type PluginListenerHandle } from "@capacitor/core";

/** One native tab. `icon` is an SF Symbol name — iOS renders it in the real UITabBar. */
export interface NativeTab {
  id: string;
  title: string;
  icon: string;
  badge?: string;
}

/**
 * The native bottom-nav bridge — a real UITabBar on iOS (genuine Liquid Glass, in
 * ios/App/App/AppDelegate.swift) and a real Material 3 BottomNavigationView on Android (in
 * android/.../com/sethucare/tabbar/NativeTabBarPlugin.kt). Both are materials CSS cannot reach. In
 * the browser and E2E the plugin is absent and the web tab bar renders instead.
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

/** True inside either native app (iOS or Android), where the plugin is registered. */
export function isNativeTabBarAvailable(): boolean {
  const platform = Capacitor.getPlatform();
  return (
    (platform === "ios" || platform === "android") && Capacitor.isPluginAvailable("NativeTabBar")
  );
}
