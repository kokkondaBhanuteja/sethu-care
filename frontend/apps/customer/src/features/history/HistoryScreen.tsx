import { useState } from "react";
import { useNavigate } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { currentPlatform } from "@sethu/core";
import { useTranslation } from "@sethu/i18n";
import { AppBar, MobileShell, Skeleton } from "@sethu/ui-web";

import { QueryBoundary } from "../../components/states/QueryBoundary";
import { DesktopNav } from "../../layouts/DesktopNav";
import { TabBar } from "../../layouts/TabBar";
import { ROUTES } from "../../routes/routes.constants";
import { HistoryBody } from "./HistoryBody";
import { fetchHistory } from "./history.api";

const HISTORY_QUERY_KEY = ["history"] as const;

/** The Bookings tab: what is happening now, and what was done. */
export function HistoryScreen() {
  const { t } = useTranslation("common");
  const navigate = useNavigate();
  const [tab, setTab] = useState<"active" | "completed">("active");

  const history = useQuery({ queryKey: HISTORY_QUERY_KEY, queryFn: fetchHistory });

  return (
    <MobileShell
      appBar={
        <AppBar title={t("nav.bookings")} actions={<DesktopNav className="hidden md:flex" />} />
      }
      platform={currentPlatform()}
      tabBar={<TabBar />}
    >
      <QueryBoundary
        isLoading={history.isPending}
        isError={history.isError}
        error={history.error}
        skeleton={<HistorySkeleton />}
        onRetry={() => void history.refetch()}
      >
        <HistoryBody
          groups={history.data ?? { active: [], completed: [] }}
          tab={tab}
          onTabChange={setTab}
          onOpen={(bookingId) => void navigate(ROUTES.booking(bookingId))}
        />
      </QueryBoundary>
    </MobileShell>
  );
}

function HistorySkeleton() {
  return (
    <div className="flex flex-col gap-3 p-4" aria-busy="true">
      <Skeleton className="h-10 w-full rounded-md" />
      {[0, 1, 2].map((row) => (
        <Skeleton key={row} className="h-20 w-full rounded-card" />
      ))}
    </div>
  );
}
