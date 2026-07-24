import { useState } from "react";
import { PanelLeft } from "lucide-react";
import { NavLink, useLocation } from "react-router";
import { useTranslation } from "@sethu/i18n";
import { sidebarMenuButtonVariants } from "@sethu/ui-web";

import { cx } from "../../lib/cx";
import { Icon } from "../../components/ui/Icon";
import { SETTINGS_SECTIONS } from "./settings.constants";

// Module-level so the collapse choice survives moving between settings sections (each renders its
// own SettingsShell, so component state would reset on every Profile → Security hop). Session-lived.
let sectionNavCollapsed = false;

/**
 * The settings section nav, built to read as a smaller sibling of the primary app rail: the same
 * white `bg-surface` surface, the same soft-blue active pill (`sidebarMenuButtonVariants`, the
 * exact map the main sidebar uses), the same PanelLeft collapse toggle and icon-rail collapsed
 * state. It runs on its OWN local collapse state rather than a nested `SidebarProvider`, so its
 * toggle never fights the main rail's Cmd/Ctrl+B. A collapsed label stays `sr-only`, so the section
 * is still announced.
 */
export function SettingsSectionNav() {
  const { t } = useTranslation("adminSettings");
  const { pathname } = useLocation();
  const [collapsed, setCollapsedState] = useState(sectionNavCollapsed);

  const setCollapsed = (next: boolean) => {
    sectionNavCollapsed = next;
    setCollapsedState(next);
  };

  return (
    <nav
      aria-label={t("sections.navLabel")}
      data-collapsed={collapsed || undefined}
      className={cx(
        "group/sidebar flex shrink-0 flex-col gap-1 rounded-card border border-border bg-surface p-3",
        "transition-[width] duration-200",
        collapsed ? "w-16" : "w-64",
      )}
    >
      <div
        className={cx(
          "mb-1 flex items-center px-1",
          collapsed ? "justify-center" : "justify-end",
        )}
      >
        <button
          type="button"
          onClick={() => setCollapsed(!collapsed)}
          aria-label={t("sections.navToggle")}
          aria-pressed={collapsed}
          className="flex size-8 items-center justify-center rounded-lg text-muted transition-colors hover:bg-inset hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-4.5"
        >
          <Icon glyph={PanelLeft} size="nav" />
        </button>
      </div>

      <ul className="flex flex-col gap-0.5">
        {SETTINGS_SECTIONS.map((section) => {
          const isActive = pathname === section.to || pathname.startsWith(`${section.to}/`);
          return (
            <li key={section.id} className="list-none">
              <NavLink
                to={section.to}
                end
                title={collapsed ? t(section.labelKey) : undefined}
                aria-current={isActive ? "page" : undefined}
                className={sidebarMenuButtonVariants({ active: isActive })}
              >
                <Icon glyph={section.icon} size="nav" />
                <span className="min-w-0 flex-1 truncate text-left group-data-[collapsed]/sidebar:sr-only">
                  {t(section.labelKey)}
                </span>
              </NavLink>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
