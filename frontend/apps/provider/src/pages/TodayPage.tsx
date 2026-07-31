import { useNavigate } from "react-router";
import { useTranslation } from "@sethu/i18n";
import { AppBar, MobileShell } from "@sethu/ui-web";

import { QueryBoundary } from "../components/states/QueryBoundary";
import { AvailabilitySwitch } from "../features/availability/AvailabilitySwitch";
import { useAvailability } from "../features/availability/useAvailability";
import { usePushPermission } from "../features/push/usePushPermission";
import { TodayBody } from "../features/today/TodayBody";
import { TodayEmpty } from "../features/today/TodayEmpty";
import { TodaySkeleton } from "../features/today/TodaySkeleton";
import { useToday } from "../features/today/useToday";
import { PROVIDER_ROUTES } from "../routes/routes.constants";

/**
 * The first screen a technician sees after signing in: what is live right now, and what got done
 * today. Route target for `PROVIDER_ROUTES.today === "/"`.
 *
 * No back button (this is the app's root) and no bottom chrome — this app has no tab bar.
 *
 * THIS is the app's composition point for `features/today/` + `features/availability/` +
 * `features/push/` — pages COMPOSE features (standards Part 1.2/3.2), so this is the one place
 * those three features' hooks and components are allowed to meet. Neither feature imports another
 * (see each one's own `CLAUDE.md`). `useOnlineLocation` is NOT called here — it used to be, but a
 * technician navigating from here to the job or account screen would unmount it while still online;
 * see `pages/AuthenticatedLayout.tsx`, this page's parent route, for where it actually lives now.
 */
export function TodayPage() {
  const { t } = useTranslation("provider");
  const navigate = useNavigate();
  const today = useToday();
  const availability = useAvailability();
  const push = usePushPermission();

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
        <TodayBody
          activeJobs={today.activeJobs}
          completedJobs={today.completedJobs}
          onOpenJob={(bookingId) => navigate(PROVIDER_ROUTES.job(bookingId))}
        />
      </QueryBoundary>
    </MobileShell>
  );
}
