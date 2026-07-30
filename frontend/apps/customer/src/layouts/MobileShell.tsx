import type { ReactNode } from "react";
import { cn } from "@sethu/ui-web";

import { TabBar } from "./TabBar";

export interface MobileShellProps {
  /** The top bar. Omitted on a screen that owns its own header art (the home hero). */
  appBar?: ReactNode;
  children: ReactNode;
  /**
   * Show the tab bar. False on any screen mid-flow, where `actionBar` carries the one decision
   * instead — a customer must not be able to wander out of a half-finished booking via a tab.
   */
  showTabs?: boolean;
  /** The sticky decision bar. Mutually exclusive with the tabs by construction, not by convention. */
  actionBar?: ReactNode;
  className?: string;
}

/**
 * The frame every customer screen mounts into: fixed chrome top and bottom, one scrolling region
 * between them.
 *
 * WHY THE SCROLL REGION IS HERE and not on <body>: with a sticky bottom bar, body-level scrolling
 * lets iOS rubber-band the whole page and drag the action bar off-screen mid-gesture — the customer
 * reaches for Confirm and it is not where it was. Constraining the scroll to `<main>` keeps the
 * chrome pinned to the viewport.
 *
 * `min-h-0` on the main is what makes that work at all: a flex child defaults to `min-height: auto`,
 * which refuses to shrink below its content, so the region grows instead of scrolling and pushes the
 * bars off the bottom of the screen.
 */
export function MobileShell({
  appBar,
  children,
  showTabs = false,
  actionBar,
  className,
}: MobileShellProps) {
  return (
    <div
      className={cn("flex h-full flex-col bg-canvas", className)}
      style={{ paddingLeft: "var(--safe-left)", paddingRight: "var(--safe-right)" }}
    >
      {appBar}

      <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain">{children}</main>

      {actionBar}
      {/* An action bar means the screen is mid-flow, so navigation is deliberately not offered. */}
      {showTabs && !actionBar ? <TabBar /> : null}
    </div>
  );
}
