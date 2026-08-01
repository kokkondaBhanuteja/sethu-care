import { NavLink } from "react-router";
import { CalendarDays, Home, ShoppingBag, User } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useTranslation } from "@sethu/i18n";
import { cn } from "@sethu/ui-web";

import { TABS } from "../routes/routes.constants";

// Icons live here rather than in routes.constants because that file is route vocabulary and this is
// presentation — the constants file must stay importable by a guard without pulling in lucide.
const TAB_ICONS: Readonly<Record<string, LucideIcon>> = {
  "nav.home": Home,
  "nav.store": ShoppingBag,
  "nav.bookings": CalendarDays,
  "nav.account": User,
};

/**
 * The bottom tab bar. Reads `--safe-bottom` so it sits above the home indicator rather than under it.
 *
 * `end` on the home tab matters: without it, NavLink treats "/" as a prefix of every route and the
 * Home tab renders active on every screen in the app.
 *
 * HIDDEN AT `md:` AND UP, unconditionally — baked into the root class rather than left for every call
 * site to remember, the same "mutually exclusive by construction" reasoning MobileShell already
 * applies to tabs vs. the action bar. `layouts/DesktopNav.tsx` is what a screen shows instead, in the
 * AppBar's `actions` slot; the two must never both be visible at the same width.
 */
export function TabBar({ className }: { className?: string }) {
  const { t } = useTranslation("common");

  return (
    <nav
      aria-label={t("nav.home")}
      className={cn("shrink-0 border-t border-border bg-surface md:hidden", className)}
      style={{ paddingBottom: "var(--safe-bottom)" }}
    >
      <ul className="flex items-stretch">
        {TABS.map((tab) => {
          const Icon = TAB_ICONS[tab.labelKey] ?? Home;
          return (
            <li key={tab.path} className="flex-1">
              <NavLink
                to={tab.path}
                end={tab.path === "/"}
                className={({ isActive }) =>
                  cn(
                    // min-h-14 keeps the whole cell — not just the label — above the 44px touch floor.
                    "flex min-h-14 flex-col items-center justify-center gap-0.5 text-xs font-medium",
                    "focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                    isActive ? "text-primary" : "text-muted",
                  )
                }
              >
                {({ isActive }) => (
                  <>
                    <Icon
                      className="size-5"
                      aria-hidden="true"
                      strokeWidth={isActive ? 2.4 : 1.8}
                    />
                    {/* The label is always visible: an icon-only bar makes a first-time user guess. */}
                    <span>{t(tab.labelKey)}</span>
                  </>
                )}
              </NavLink>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
