import type { ReactNode } from "react";
import { useNavigate } from "react-router";
import { ChevronLeft } from "lucide-react";
import { useTranslation } from "@sethu/i18n";
import { cn } from "@sethu/ui-web";

export interface AppBarProps {
  title: string;
  /** Shows a back affordance. Omit on a tab root, where there is nowhere to go back to. */
  showBack?: boolean;
  /** Where back goes. Defaults to browser history, which is right almost always. */
  onBack?: () => void;
  /** Trailing slot — a help link, a step count. */
  actions?: ReactNode;
  className?: string;
}

/**
 * The top bar. Reads `--safe-top` so its content clears the notch.
 *
 * The 44px back button is the floor for a touch target, not a style choice: this is the control
 * someone reaches for one-handed while holding a phone in the other hand.
 */
export function AppBar({ title, showBack = false, onBack, actions, className }: AppBarProps) {
  const navigate = useNavigate();
  const { t } = useTranslation("common");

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
            onClick={() => (onBack ? onBack() : void navigate(-1))}
            aria-label={t("actions.back")}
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
