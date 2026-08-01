import { NavLink } from "react-router";
import { useTranslation } from "@sethu/i18n";
import { cn } from "@sethu/ui-web";

import { TABS } from "../routes/routes.constants";

/**
 * The desktop replacement for the bottom TabBar — a horizontal row in the AppBar's `actions` slot.
 *
 * WHY A REPLACEMENT RATHER THAN A SQUEEZED TabBar: a bottom tab bar is a thumb-reach pattern for a
 * phone held in one hand. On a desktop browser there is no thumb to reach with and no home indicator
 * to clear — stretching the same bar across a 1920px window would put Home, Bookings and Account 800px
 * apart with nothing between them, and it still floats disconnected from the page's own top chrome the
 * way Urban Company's own desktop site does not. Every screen that mounts `<TabBar/>` mounts this
 * instead at `md:` and up (see routes/routes.constants's `TABS`, the single source both read), via
 * `className="hidden md:flex"` here and `"md:hidden"` on TabBar — never both, never neither.
 */
export function DesktopNav({ className }: { className?: string }) {
  const { t } = useTranslation("common");

  return (
    <nav aria-label={t("nav.home")} className={cn("items-center gap-1", className)}>
      {TABS.map((tab) => (
        <NavLink
          key={tab.path}
          to={tab.path}
          end={tab.path === "/"}
          className={({ isActive }) =>
            cn(
              "flex h-11 items-center rounded-md px-3 text-sm font-medium",
              "focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
              isActive ? "text-primary" : "text-muted hover:text-ink",
            )
          }
        >
          {t(tab.labelKey)}
        </NavLink>
      ))}
    </nav>
  );
}
