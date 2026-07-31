import { useEffect } from "react";
import { Route, Routes } from "react-router";
import { useTranslation } from "@sethu/i18n";

import { JobScreen } from "./features/job/JobScreen";
import { SignInScreen } from "./features/auth/SignInScreen";
import { useSession } from "./features/auth/session.store";
import { RequireSession } from "./routes/RequireSession";
import { PROVIDER_ROUTES } from "./routes/routes.constants";

/**
 * The route table, and the only place a screen is bound to a URL.
 *
 * Session hydration lives here rather than in main.tsx because it is asynchronous and its result is
 * rendered: RequireSession waits on `status === "loading"`, so the read has to happen inside the
 * tree that observes it (mirrors apps/customer/src/App.tsx).
 */
export default function App() {
  const hydrateSession = useSession((state) => state.hydrate);

  useEffect(() => {
    void hydrateSession();
  }, [hydrateSession]);

  return (
    <Routes>
      <Route path={PROVIDER_ROUTES.signIn} element={<SignInScreen />} />

      {/* Every screen below needs a technician. Their bodies are Task 9–13's; this task lands the
          route table, the guard, and a screen that says plainly it is not built yet. */}
      <Route
        path={PROVIDER_ROUTES.today}
        element={
          <RequireSession>
            <TodayPlaceholder />
          </RequireSession>
        }
      />
      <Route
        path={PROVIDER_ROUTES.jobPattern}
        element={
          <RequireSession>
            <JobPlaceholder />
          </RequireSession>
        }
      />
      <Route
        path={PROVIDER_ROUTES.account}
        element={
          <RequireSession>
            <AccountPlaceholder />
          </RequireSession>
        }
      />
      <Route
        path={PROVIDER_ROUTES.notificationsRequired}
        element={
          <RequireSession>
            <NotificationsRequiredPlaceholder />
          </RequireSession>
        }
      />

      {/* Retained as an ops break-glass for a broken handset (src/lib/jobToken.ts). No session is
          required, and nothing here sniffs the path to choose a credential. */}
      <Route path={PROVIDER_ROUTES.jobLink} element={<JobScreen />} />

      <Route path="*" element={<InvalidLink />} />
    </Routes>
  );
}

function PlaceholderMessage({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-2 bg-canvas p-6 text-center">
      <p className="text-base font-semibold text-ink">{title}</p>
      <p className="max-w-xs text-sm text-muted">{subtitle}</p>
    </main>
  );
}

function TodayPlaceholder() {
  const { t } = useTranslation("provider");
  return <PlaceholderMessage title={t("placeholder.today")} subtitle={t("placeholder.subtitle")} />;
}

function JobPlaceholder() {
  const { t } = useTranslation("provider");
  return <PlaceholderMessage title={t("placeholder.job")} subtitle={t("placeholder.subtitle")} />;
}

function AccountPlaceholder() {
  const { t } = useTranslation("provider");
  return (
    <PlaceholderMessage title={t("placeholder.account")} subtitle={t("placeholder.subtitle")} />
  );
}

function NotificationsRequiredPlaceholder() {
  const { t } = useTranslation("provider");
  return (
    <PlaceholderMessage
      title={t("placeholder.notificationsRequired")}
      subtitle={t("placeholder.subtitle")}
    />
  );
}

function InvalidLink() {
  const { t } = useTranslation("jobs");
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-2 bg-canvas p-6 text-center">
      <p className="text-base font-semibold text-ink">{t("list.empty")}</p>
      <p className="max-w-xs text-sm text-muted">{t("photos.notConfigured")}</p>
    </main>
  );
}
