import type { ReactNode } from "react";
import { useNavigate, useParams } from "react-router";
import { useTranslation } from "@sethu/i18n";
import { AppBar, MobileShell, Skeleton } from "@sethu/ui-web";

import { QueryBoundary } from "../../components/states/QueryBoundary";
import { LiveBookingBody } from "./LiveBookingBody";
import { useLiveBooking } from "./useLiveBooking";

export interface LiveBookingScreenProps {
  /** See `LiveBookingBody`'s own doc comment on this slot — `App.tsx` is what actually supplies
   *  `features/push/PushOptInPrompt` here, since this feature must not import that one directly. */
  notificationsBanner?: ReactNode;
}

/**
 * The live booking screen — the data-owning half.
 *
 * Guarded, and the ownership check is server-side too: `getBooking` goes through `GetFor`, so guessing
 * another customer's booking id returns 403 rather than their address and their technician's identity.
 */
export function LiveBookingScreen({ notificationsBanner }: LiveBookingScreenProps) {
  const { bookingId = "" } = useParams();
  const navigate = useNavigate();
  const { t } = useTranslation("live");
  const { t: tCommon } = useTranslation("common");
  const live = useLiveBooking(bookingId);

  return (
    <MobileShell
      appBar={
        <AppBar
          title={t("title")}
          showBack
          backLabel={tCommon("actions.back")}
          onBack={() => void navigate(-1)}
        />
      }
    >
      <QueryBoundary
        isLoading={live.isLoading}
        isError={live.isError}
        error={live.error}
        skeleton={<LiveSkeleton />}
        onRetry={live.refresh}
      >
        {live.booking ? (
          <LiveBookingBody
            booking={live.booking}
            now={live.now}
            isStale={live.isStale}
            onRefresh={live.refresh}
            onCancel={() => live.act("CANCEL")}
            onVerifyStart={() => live.act("VERIFY_START")}
            onVerifyCompletion={() => live.act("VERIFY_COMPLETION")}
            isActing={live.isActing}
            notificationsBanner={notificationsBanner}
          />
        ) : (
          // Read succeeded but produced nothing renderable — an unknown id, or a state the mapper could
          // not narrow. Not an error: nothing failed.
          <div className="flex flex-col items-center gap-2 px-6 py-16 text-center">
            <p className="text-base font-semibold text-ink">{tCommon("notFound.title")}</p>
            <p className="max-w-xs text-sm text-muted">{tCommon("notFound.subtitle")}</p>
          </div>
        )}
      </QueryBoundary>
    </MobileShell>
  );
}

function LiveSkeleton() {
  return (
    <div className="flex flex-col gap-4 p-4" aria-busy="true">
      <Skeleton className="h-6 w-56" />
      <Skeleton className="h-20 w-full rounded-card" />
      <Skeleton className="h-16 w-full rounded-card" />
      <Skeleton className="h-16 w-full rounded-card" />
    </div>
  );
}
