import { useTranslation } from "@sethu/i18n";
import { AppBar, MobileShell } from "@sethu/ui-web";

import { QueryBoundary } from "../../components/states/QueryBoundary";
import { TodayBody } from "./TodayBody";
import { TodayEmpty } from "./TodayEmpty";
import { TodaySkeleton } from "./TodaySkeleton";
import { useToday } from "./useToday";

/**
 * The first screen a technician sees after signing in: what is live right now, and what got done
 * today.
 *
 * No back button (this is the app's root, `PROVIDER_ROUTES.today === "/"`) and no bottom chrome —
 * this app has no tab bar, and the availability switch that will eventually sit in the app bar's
 * `actions` slot is a later task, so `platform` is omitted rather than passed to inert chrome.
 */
export function TodayScreen() {
  const { t } = useTranslation("provider");
  const today = useToday();
  const isEmpty = today.activeJobs.length === 0 && today.completedJobs.length === 0;

  return (
    <MobileShell appBar={<AppBar title={t("today.title")} />}>
      <QueryBoundary
        isLoading={today.isLoading}
        isError={today.isError}
        error={today.error}
        isEmpty={isEmpty}
        skeleton={<TodaySkeleton />}
        empty={<TodayEmpty isOnline={today.isOnline} />}
        onRetry={today.refetch}
      >
        <TodayBody activeJobs={today.activeJobs} completedJobs={today.completedJobs} />
      </QueryBoundary>
    </MobileShell>
  );
}
