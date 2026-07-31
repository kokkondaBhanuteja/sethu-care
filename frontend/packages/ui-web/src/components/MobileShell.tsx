import type { ReactNode } from "react";

import { cn } from "../lib/cn";

/**
 * The runtime surface the shell picks its bottom-chrome treatment for.
 *
 * Deliberately NOT resolved inside this package by importing `currentPlatform()` from `@sethu/core` —
 * that would pull `@capacitor/core` into a package Storybook and this test suite run with no native
 * shell to resolve it against. The app supplies the real value (`currentPlatform()`, stamped by
 * `stampPlatform()` at boot) at the call site, the same way `backLabel` is a prop rather than an
 * `@sethu/i18n` lookup. Storybook and tests override it explicitly so both treatments are reviewable
 * without a device.
 */
export type ShellPlatform = "web" | "ios" | "android";

export interface MobileShellProps {
  /** The top bar. Omitted on a screen that owns its own header art (the home hero). */
  appBar?: ReactNode;
  children: ReactNode;
  /**
   * The bottom navigation, as a SLOT rather than a component.
   *
   * WHY A SLOT. The customer's TabBar reads that app's own route table, which has no business in a
   * shared package — and the provider app has no tabs at all. Taking the bar as a node lets each app
   * own its navigation while this package owns the frame and the one rule below.
   */
  tabBar?: ReactNode;
  /** The sticky decision bar. Mutually exclusive with the tabs by construction, not by convention. */
  actionBar?: ReactNode;
  className?: string;
  /** @default "web" — the neutral chrome Storybook, tests and the E2E harness assert against. */
  platform?: ShellPlatform;
}

/**
 * The frame every mobile screen mounts into: fixed chrome top and bottom, one scrolling region
 * between them.
 *
 * WHY THE SCROLL REGION IS HERE and not on <body>: with a sticky bottom bar, body-level scrolling lets
 * iOS rubber-band the whole page and drag the action bar off-screen mid-gesture — the user reaches for
 * Confirm and it is not where it was. Constraining the scroll to `<main>` keeps the chrome pinned to
 * the viewport.
 *
 * `min-h-0` on the main is what makes that work at all: a flex child defaults to `min-height: auto`,
 * which refuses to shrink below its content, so the region grows instead of scrolling and pushes the
 * bars off the bottom of the screen.
 */
export function MobileShell({
  appBar,
  children,
  tabBar,
  actionBar,
  className,
  platform = "web",
}: MobileShellProps) {
  // An action bar means the screen is mid-flow, so navigation is deliberately not offered — the rule
  // the whole booking flow depends on, enforced here by construction rather than by every call site
  // remembering to omit `tabBar` itself.
  const bottomBar = actionBar ?? tabBar;

  // Only the tab-bar branch gets the wrapper's extra Android clearance below. ActionBar (the shared
  // component this package owns, see ActionBar.tsx) already adds the same buffer to its own padding
  // when given `platform="android"`; adding it again here would double the gap under a screen mid-flow.
  const isTabBarBottom = !actionBar && Boolean(tabBar);

  return (
    <div
      className={cn("flex h-full flex-col bg-canvas", className)}
      style={{ paddingLeft: "var(--safe-left)", paddingRight: "var(--safe-right)" }}
    >
      {appBar}

      <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain">{children}</main>

      {bottomBar ? (
        <div
          className={cn(
            "shrink-0",
            // Edge-to-edge Android WebViews can under-report env(safe-area-inset-bottom) for the
            // gesture-navigation strip, so --safe-bottom alone is not always enough — the admin
            // console hit exactly this gap (commit 79ab116) and fixed it with an extra buffer beyond
            // the inset. TabBar stays app-local (it reads that app's own route table), so the shell
            // adds the buffer from outside rather than reaching into a component it does not own.
            platform === "android" && isTabBarBottom && "pb-2",
          )}
        >
          {bottomBar}
        </div>
      ) : null}
    </div>
  );
}
