import { ArrowUpRight } from "lucide-react";
import { Link } from "react-router";
import { useTranslation } from "@sethu/i18n";

import { Icon } from "../../components/ui/Icon";
import { ROUTES } from "../../routes/routes.constants";

/**
 * The §6.28 footer: this screen is situational awareness, not analysis, and it says so — the deeper
 * cuts (custom ranges, cross-filters, exports) live in Reports, reached through this one link rather
 * than smuggled onto a phone-sized chart.
 */
export function AnalyticsFooter() {
  const { t } = useTranslation("adminAnalytics");

  return (
    <Link
      to={ROUTES.reports}
      className="flex items-center justify-center gap-1.5 rounded-card border border-border bg-surface px-4 py-3 text-label font-medium text-link transition-colors hover:bg-inset"
    >
      {t("footer.link")}
      <Icon glyph={ArrowUpRight} size="sm" />
    </Link>
  );
}
