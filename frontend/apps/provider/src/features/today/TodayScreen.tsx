import { useNavigate } from "react-router";
import { useTranslation } from "@sethu/i18n";
import { AppBar, MobileShell } from "@sethu/ui-web";

import { QueryBoundary } from "../../components/states/QueryBoundary";
import { AvailabilitySwitch } from "../availability/AvailabilitySwitch";
import { useAvailability } from "../availability/useAvailability";
import { useOnlineLocation } from "../availability/useOnlineLocation";
import { usePushPermission } from "../push/usePushPermission";
import { PROVIDER_ROUTES } from "../../routes/routes.constants";
import { TodayBody } from "./TodayBody";
import { TodayEmpty } from "./TodayEmpty";
import { TodaySkeleton } from "./TodaySkeleton";
import { useToday } from "./useToday";

/**
 * The first screen a technician sees after signing in: what is live right now, and what got done
 * today.
 *
 * No back button (this is the app's root, `PROVIDER_ROUTES.today === "/"`) and no bottom chrome —
 * this app has no tab bar.
 *
 * ALSO this app's composition point for the availability switch (`features/availability/`) — apps/
 * provider has no `pages/` layer yet (this app has exactly one real screen), so this file is where
 * today's jobs and the technician's own availability meet, deliberately, rather than mixing their
 * data (see today/CLAUDE.md and availability/CLAUDE.md). `useOnlineLocation` is mounted here too:
 * it needs `online` from `useAvailability`, and this is the only screen currently mounted long
 * enough to hold a location watch.
 */
export function TodayScreen() {
  const { t } = useTranslation("provider");
  const navigate = useNavigate();
  const today = useToday();
  const availability = useAvailability();
  const push = usePushPermission();

  useOnlineLocation(availability.online);

  const isEmpty = today.activeJobs.length === 0 && today.completedJobs.length === 0;

  return (
    <MobileShell
      appBar={
        <AppBar
          title={t("today.title")}
          actions={
            <AvailabilitySwitch
              online={availability.online}
              standing={availability.standing}
              isPushBlocked={push.isBlocking}
              busy={availability.isPending}
              onToggle={availability.setOnline}
              onRequireNotifications={() => navigate(PROVIDER_ROUTES.notificationsRequired)}
            />
          }
        />
      }
    >
      <QueryBoundary
        isLoading={today.isLoading}
        isError={today.isError}
        error={today.error}
        isEmpty={isEmpty}
        skeleton={<TodaySkeleton />}
        empty={<TodayEmpty isOnline={availability.online} />}
        onRetry={today.refetch}
      >
        <TodayBody activeJobs={today.activeJobs} completedJobs={today.completedJobs} />
      </QueryBoundary>
    </MobileShell>
  );
}
