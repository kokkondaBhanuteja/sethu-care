import { RefreshCw } from "lucide-react";
import { useTranslation } from "@sethu/i18n";

import { Icon } from "../../components/ui/Icon";
import { MobileAppBar } from "../../layouts/MobileAppBar";
import { MobileScroll } from "../../layouts/PageMain";
import { AnalyticsContent } from "./AnalyticsContent";
import { AnalyticsPeriodSwitch } from "./AnalyticsPeriodSwitch";
import { useAnalytics } from "./useAnalytics";

/**
 * §6.28 on the phone: app bar with a refresh action, the period switch pinned above the scrolling
 * content, then the metric set and the stacked breakdowns. Reached from the More menu, so the bar
 * carries a back affordance.
 */
export function AnalyticsSummaryMobile() {
  const { t } = useTranslation("adminAnalytics");
  const analytics = useAnalytics();

  return (
    <>
      <MobileAppBar
        title={t("title")}
        showBack
        actions={
          <button
            type="button"
            aria-label={t("state.refresh")}
            onClick={() => void analytics.query.refetch()}
          >
            <Icon glyph={RefreshCw} size="lg" />
          </button>
        }
      />

      <MobileScroll padFor="tabbar">
        <div className="flex flex-col gap-6 px-4 py-4">
          <AnalyticsPeriodSwitch value={analytics.period} onChange={analytics.setPeriod} />
          <AnalyticsContent query={analytics.query} />
        </div>
      </MobileScroll>
    </>
  );
}
