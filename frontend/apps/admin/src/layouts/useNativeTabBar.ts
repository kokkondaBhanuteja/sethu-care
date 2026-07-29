import { useEffect } from "react";
import { useLocation, useNavigate } from "react-router";
import { Capacitor } from "@capacitor/core";
import { useTranslation } from "@sethu/i18n";

import { isNativeTabBarAvailable, nativeTabBar } from "../lib/nativeTabBar";
import { useShellCounters } from "../queries/useShellCounters";
import { tabForPath } from "../routes/routes.constants";
import { MOBILE_TABS } from "./navigation.constants";

/** iOS SF Symbol names — the native counterpart of each tab's lucide glyph. */
const IOS_SYMBOLS: Record<string, string> = {
  live: "waveform.path.ecg",
  bookings: "list.clipboard",
  providers: "person.2.fill",
  alerts: "bell.fill",
  more: "ellipsis",
};

/** Android drawable resource names (res/drawable/ic_tab_*.xml). */
const ANDROID_DRAWABLES: Record<string, string> = {
  live: "ic_tab_live",
  bookings: "ic_tab_bookings",
  providers: "ic_tab_providers",
  alerts: "ic_tab_alerts",
  more: "ic_tab_more",
};

function iconForTab(tab: string): string {
  const set = Capacitor.getPlatform() === "android" ? ANDROID_DRAWABLES : IOS_SYMBOLS;
  return set[tab] ?? "";
}

function badgeValue(count: number): string {
  if (count <= 0) return "";
  return count > 9 ? "9+" : String(count);
}

/**
 * Drives the native iOS UITabBar (real Liquid Glass) from the same sources the web bar uses: the
 * route table for the active tab, the shell counters for badges, and full-screen-task state for
 * visibility. A tap on the native bar navigates the React router. A no-op when the native plugin
 * is absent (Android, browser, E2E) — those keep the web `<TabBar>`.
 */
export function useNativeTabBar(isTask: boolean): void {
  const { t } = useTranslation("adminShell");
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const counters = useShellCounters();
  const activeTab = tabForPath(pathname);
  const available = isNativeTabBarAvailable();

  // Configure once, and re-configure if the labels change (language). Tap → navigate.
  useEffect(() => {
    if (!available) return;
    const tabs = MOBILE_TABS.map((tab) => ({
      id: tab.tab,
      title: t(tab.labelKey),
      icon: iconForTab(tab.tab),
      badge: tab.badge ? badgeValue(counters[tab.badge]) : "",
    }));
    void nativeTabBar.configure({ tabs, activeId: activeTab ?? undefined });

    const listener = nativeTabBar.addListener("tabSelected", (event) => {
      const target = MOBILE_TABS.find((tab) => tab.tab === event.id);
      if (target) navigate(target.to);
    });
    return () => {
      void listener.then((handle) => handle.remove());
    };
    // Configure is idempotent; re-run only when the translated labels change. The badge counters and
    // the active tab are pushed by the two effects below, so they are deliberately not dependencies.
  }, [available, t]);

  // Keep the highlighted tab in step with the route.
  useEffect(() => {
    if (!available || !activeTab) return;
    void nativeTabBar.setActiveTab({ id: activeTab });
  }, [available, activeTab]);

  // Push badge counts as they change.
  useEffect(() => {
    if (!available) return;
    for (const tab of MOBILE_TABS) {
      if (tab.badge)
        void nativeTabBar.setBadge({ id: tab.tab, value: badgeValue(counters[tab.badge]) });
    }
  }, [available, counters]);

  // Full-screen destructive tasks draw no tab bar — the same safety rule the web shell follows.
  useEffect(() => {
    if (!available) return;
    void (isTask ? nativeTabBar.hide() : nativeTabBar.show());
  }, [available, isTask]);
}
