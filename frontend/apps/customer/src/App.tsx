import { useEffect } from "react";
import { Route, Routes } from "react-router";
import { useSession } from "@sethu/core";
import { useTranslation } from "@sethu/i18n";

import { AppBar } from "./layouts/AppBar";
import { MobileShell } from "./layouts/MobileShell";
import { RequireAuth } from "./routes/RequireAuth";
import { ROUTE_PATTERNS } from "./routes/routes.constants";

/**
 * The route table, and the only place a screen is bound to a URL.
 *
 * Session hydration lives here rather than in main.tsx because it is asynchronous and its result is
 * rendered: RequireAuth waits on `status === "loading"`, so the read has to happen inside the tree
 * that observes it.
 */
export default function App() {
  const hydrate = useSession((state) => state.hydrate);

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  return (
    <Routes>
      <Route path={ROUTE_PATTERNS.home} element={<PendingScreen titleKey="nav.home" tabs />} />
      <Route path={ROUTE_PATTERNS.services} element={<PendingScreen titleKey="nav.home" />} />
      <Route path={ROUTE_PATTERNS.service} element={<PendingScreen titleKey="nav.home" />} />
      <Route path={ROUTE_PATTERNS.signIn} element={<PendingScreen titleKey="account.title" />} />

      {/* The tail of the funnel and the account tab need a customer; browsing does not. */}
      <Route
        path={ROUTE_PATTERNS.address}
        element={
          <RequireAuth>
            <PendingScreen titleKey="nav.account" />
          </RequireAuth>
        }
      />
      <Route
        path={ROUTE_PATTERNS.confirm}
        element={
          <RequireAuth>
            <PendingScreen titleKey="nav.bookings" />
          </RequireAuth>
        }
      />
      <Route
        path={ROUTE_PATTERNS.booking}
        element={
          <RequireAuth>
            <PendingScreen titleKey="nav.bookings" />
          </RequireAuth>
        }
      />
      <Route
        path={ROUTE_PATTERNS.bookings}
        element={
          <RequireAuth>
            <PendingScreen titleKey="nav.bookings" tabs />
          </RequireAuth>
        }
      />
      <Route
        path={ROUTE_PATTERNS.account}
        element={
          <RequireAuth>
            <PendingScreen titleKey="nav.account" tabs />
          </RequireAuth>
        }
      />

      <Route path={ROUTE_PATTERNS.notFound} element={<NotFoundScreen />} />
    </Routes>
  );
}

/**
 * Placeholder for a screen that is routed but not yet built (F2–F7).
 *
 * It renders inside the real shell rather than instead of it, so the frame — safe areas, the scroll
 * region, the tab bar — is exercised and reviewable now, and each feature replaces one element in the
 * table above without touching the chrome.
 *
 * It says plainly that the screen is not built. A placeholder dressed up as a finished screen is how
 * a demo accidentally reports progress that does not exist.
 */
function PendingScreen({ titleKey, tabs = false }: { titleKey: string; tabs?: boolean }) {
  const { t } = useTranslation("common");
  return (
    <MobileShell appBar={<AppBar title={t(titleKey)} showBack={!tabs} />} showTabs={tabs}>
      <div className="flex flex-col items-center gap-2 px-6 py-16 text-center">
        <p className="text-base font-semibold text-ink">{t(titleKey)}</p>
        <p className="text-sm text-muted">Not built yet.</p>
      </div>
    </MobileShell>
  );
}

function NotFoundScreen() {
  const { t } = useTranslation("common");
  return (
    <MobileShell appBar={<AppBar title={t("notFound.title")} showBack />}>
      <div className="flex flex-col items-center gap-2 px-6 py-16 text-center">
        <p className="text-base font-semibold text-ink">{t("notFound.title")}</p>
        <p className="max-w-xs text-sm text-muted">{t("notFound.subtitle")}</p>
      </div>
    </MobileShell>
  );
}
