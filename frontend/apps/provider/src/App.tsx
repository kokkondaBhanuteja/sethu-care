import { useEffect } from "react";
import { Route, Routes } from "react-router";
import { useTranslation } from "@sethu/i18n";

import { Toaster } from "./components/states/Toaster";
import { JobScreen } from "./features/job/JobScreen";
import { SignInScreen } from "./features/auth/SignInScreen";
import { useSession } from "./features/auth/session.store";
import { PushRequiredScreen } from "./features/push/PushRequiredScreen";
import { usePushNotificationListeners } from "./features/push/usePushNotificationListeners";
import { AuthenticatedLayout } from "./pages/AuthenticatedLayout";
import { TodayPage } from "./pages/TodayPage";
import { RequirePushPermission } from "./routes/RequirePushPermission";
import { RequireSession } from "./routes/RequireSession";
import { PROVIDER_ROUTES } from "./routes/routes.constants";

/**
 * The route table, and the only place a screen is bound to a URL.
 *
 * Session hydration lives here rather than in main.tsx because it is asynchronous and its result is
 * rendered: RequireSession waits on `status === "loading"`, so the read has to happen inside the
 * tree that observes it (mirrors apps/customer/src/App.tsx).
 *
 * `usePushNotificationListeners` is mounted here too, unconditionally — like session hydration, it
 * is an app-lifetime concern, not a per-route one. See its own comment for why it must NOT be
 * attached inside `RequirePushPermission` instead (that would attach/detach it on every navigation).
 *
 * `<Toaster />` sits alongside `<Routes>`, not inside any one route — the availability switch (the
 * first mutation in this app) needs its failure toast to survive the navigation
 * `resolveAvailabilityAction` itself can trigger (routing a blocked tap to
 * `notificationsRequired`), the same reason apps/customer's `Toaster` sits outside its routes.
 */
export default function App() {
  const hydrateSession = useSession((state) => state.hydrate);

  useEffect(() => {
    void hydrateSession();
  }, [hydrateSession]);

  usePushNotificationListeners();

  return (
    <>
      <Routes>
        <Route path={PROVIDER_ROUTES.signIn} element={<SignInScreen />} />

        {/* Every screen below needs a technician, AND (below notificationsRequired itself) a
            resolved push permission. today/job/account are a NESTED route sharing one parent
            element, `AuthenticatedLayout` (pages/) — that is what makes the availability switch's
            location watch (mounted inside it) survive navigation between them, rather than dying
            with whichever screen's own mount used to hold it. See pages/CLAUDE.md. today/ is
            Task 9's real screen (now `pages/TodayPage.tsx`); job/account are still Task 11/13's
            placeholder bodies. */}
        <Route
          element={
            <RequireSession>
              <RequirePushPermission>
                <AuthenticatedLayout />
              </RequirePushPermission>
            </RequireSession>
          }
        >
          <Route path={PROVIDER_ROUTES.today} element={<TodayPage />} />
          <Route path={PROVIDER_ROUTES.jobPattern} element={<JobPlaceholder />} />
          <Route path={PROVIDER_ROUTES.account} element={<AccountPlaceholder />} />
        </Route>
        {/* NOT wrapped in RequirePushPermission — that would redirect this destination into itself. */}
        <Route
          path={PROVIDER_ROUTES.notificationsRequired}
          element={
            <RequireSession>
              <PushRequiredScreen />
            </RequireSession>
          }
        />

        {/* Retained as an ops break-glass for a broken handset (src/lib/jobToken.ts). No session is
            required, and nothing here sniffs the path to choose a credential. */}
        <Route path={PROVIDER_ROUTES.jobLink} element={<JobScreen />} />

        <Route path="*" element={<InvalidLink />} />
      </Routes>
      <Toaster />
    </>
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

function InvalidLink() {
  const { t } = useTranslation("jobs");
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-2 bg-canvas p-6 text-center">
      <p className="text-base font-semibold text-ink">{t("list.empty")}</p>
      <p className="max-w-xs text-sm text-muted">{t("photos.notConfigured")}</p>
    </main>
  );
}
