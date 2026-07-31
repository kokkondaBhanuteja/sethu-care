import type { ReactNode } from "react";
import { ChevronLeft } from "lucide-react";

import { cn } from "../lib/cn";

export interface AppBarProps {
  title: string;
  /** Shows a back affordance. Omit on a tab root, where there is nowhere to go back to. */
  showBack?: boolean;
  /**
   * Accessible name for the back button. REQUIRED when showBack is set.
   *
   * It is a prop rather than a translation lookup because this package must not import
   * @sethu/i18n — a component that resolves its own copy cannot be reviewed in Storybook across
   * three locales, which is what the locale toolbar exists for.
   */
  backLabel?: string;
  /** Where back goes. The app owns navigation; this package owns the frame. */
  onBack?: () => void;
  /** Trailing slot — a help link, a step count, an availability switch. */
  actions?: ReactNode;
  className?: string;
}

/**
 * The top bar. Reads `--safe-top` so its content clears the notch.
 *
 * The 44px back button is the floor for a touch target, not a style choice: this is the control
 * someone reaches for one-handed while holding a phone in the other hand.
 */
export function AppBar({
  title,
  showBack = false,
  backLabel,
  onBack,
  actions,
  className,
}: AppBarProps) {
  return (
    <header
      className={cn(
        "sticky top-0 z-20 flex shrink-0 items-center gap-1 border-b border-border bg-surface px-2",
        className,
      )}
      style={{ paddingTop: "var(--safe-top)" }}
    >
      <div className="flex h-14 w-full items-center gap-1">
        {showBack ? (
          <button
            type="button"
            onClick={onBack}
            aria-label={backLabel}
            className="flex size-11 shrink-0 items-center justify-center rounded-full text-ink hover:bg-inset focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            <ChevronLeft className="size-5" aria-hidden="true" />
          </button>
        ) : (
          <span className="w-2" />
        )}

        {/* truncate, not wrap: a two-line bar shifts every screen below it by 20px. */}
        <h1 className="min-w-0 flex-1 truncate text-base font-semibold text-ink">{title}</h1>

        {actions ? <div className="flex shrink-0 items-center gap-1">{actions}</div> : null}
      </div>
    </header>
  );
}
