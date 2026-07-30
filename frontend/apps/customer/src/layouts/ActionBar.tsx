import type { ReactNode } from "react";
import { cn } from "@sethu/ui-web";

export interface ActionBarProps {
  /** The one primary action. A screen with two equal primaries has not decided what it is for. */
  children: ReactNode;
  /** Supporting line above the button — a total, a countdown, a constraint. */
  caption?: ReactNode;
  className?: string;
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
 */
export function ActionBar({ children, caption, className }: ActionBarProps) {
  return (
    <div
      className={cn(
        "shrink-0 border-t border-border bg-surface px-4 pt-3 shadow-lifted",
        className,
      )}
      style={{ paddingBottom: "calc(var(--safe-bottom) + 0.75rem)" }}
    >
      {caption ? <div className="pb-2 text-center text-sm text-muted">{caption}</div> : null}
      {children}
    </div>
  );
}
