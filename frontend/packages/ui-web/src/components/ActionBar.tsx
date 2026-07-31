import type { ReactNode } from "react";
import { cva } from "class-variance-authority";

import { cn } from "../lib/cn";
import type { ShellPlatform } from "./MobileShell";

// The "web" leg is the neutral bar Storybook, tests and the E2E harness assert against; it must never
// move. iOS and Android both drop the hairline border for an edge-to-edge look — iOS trades it for a
// translucent, blurred surface, Android for a flat one carried by the shadow alone (see the component
// doc below for why).
const actionBarVariants = cva("shrink-0 px-4 pt-3 shadow-lifted", {
  variants: {
    platform: {
      web: "border-t border-border bg-surface",
      ios: "border-t-0 bg-surface/80 backdrop-blur-md",
      android: "border-t-0 bg-surface",
    },
  },
  defaultVariants: { platform: "web" },
});

export interface ActionBarProps {
  /** The one primary action. A screen with two equal primaries has not decided what it is for. */
  children: ReactNode;
  /** Supporting line above the button — a total, a countdown, a constraint. */
  caption?: ReactNode;
  className?: string;
  /**
   * The runtime platform, for the bottom-chrome treatment only. See `MobileShellProps.platform` for
   * why this is a prop rather than something this package resolves for itself.
   * @default "web"
   */
  platform?: ShellPlatform;
}

/**
 * The sticky bottom bar that carries a screen's single decision: Book, Confirm, Pay.
 *
 * Separate from TabBar because the two are never both the right answer. A screen mid-flow — choosing
 * an address, confirming a booking — replaces navigation with the decision, so a customer cannot
 * wander out of a half-finished booking by tapping a tab. MobileShell takes one or the other.
 *
 * It reads `--safe-bottom` for the same reason TabBar does: on a device with a home indicator, a
 * button flush to the bottom edge is a button partly under the gesture area.
 *
 * PLATFORM. iOS gets a translucent, blurred surface so content scrolling under it reads as depth
 * rather than a hard gap. Android gets the same edge-to-edge treatment plus EXTRA clearance beyond
 * `--safe-bottom`: edge-to-edge Android WebViews can under-report `env(safe-area-inset-bottom)` for the
 * gesture-navigation strip, which is the exact gap commit 79ab116 closed for the admin console's
 * native tab bar — made shell behaviour here instead of staying app-local, so the next app does not
 * repeat it.
 */
export function ActionBar({ children, caption, className, platform = "web" }: ActionBarProps) {
  return (
    <div
      className={cn(actionBarVariants({ platform }), className)}
      style={{
        paddingBottom:
          platform === "android"
            ? "calc(var(--safe-bottom) + 1.5rem)"
            : "calc(var(--safe-bottom) + 0.75rem)",
      }}
    >
      {caption ? <div className="pb-2 text-center text-sm text-muted">{caption}</div> : null}
      {children}
    </div>
  );
}

export { actionBarVariants };
