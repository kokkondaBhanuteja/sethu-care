import { RefreshCw } from "lucide-react";
import { useTranslation } from "@sethu/i18n";

import { Icon } from "../../components/ui/Icon";
import { PageMain } from "../../layouts/PageMain";
import { Topbar } from "../../layouts/Topbar";
import { AnalyticsContent } from "./AnalyticsContent";
import { AnalyticsPeriodSwitch } from "./AnalyticsPeriodSwitch";
import { useAnalytics } from "./useAnalytics";

/**
 * §6.28 on the wider canvas: the period switch and refresh sit as topbar page actions (the screen's
 * one header), then the metric set and breakdowns in the PageShell rhythm. The breakdown cards
 * spread to three columns from `xl:` up; nothing here gains a filter or a custom range the mobile
 * screen lacks — the deeper cuts stay in Reports, behind the footer link.
 */
export function AnalyticsSummaryDesktop() {
  const { t } = useTranslation("adminAnalytics");
  const analytics = useAnalytics();

  return (
    <>
      <Topbar
        title={t("title")}
        actions={
          <div className="flex items-center gap-2">
            <AnalyticsPeriodSwitch value={analytics.period} onChange={analytics.setPeriod} />
            <button
              type="button"
              aria-label={t("state.refresh")}
              onClick={() => void analytics.query.refetch()}
              className="flex size-9 items-center justify-center rounded-lg text-muted transition-colors hover:bg-inset hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Icon glyph={RefreshCw} size="lg" />
            </button>
          </div>
        }
      />

      <PageMain>
        <AnalyticsContent query={analytics.query} />
      </PageMain>
    </>
  );
}
