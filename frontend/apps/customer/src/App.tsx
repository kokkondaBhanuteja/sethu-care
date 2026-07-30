import { useEffect } from "react";
import { Route, Routes } from "react-router";
import { usePreferences, useSession } from "@sethu/core";
import { useTranslation } from "@sethu/i18n";

import { AccountScreen } from "./features/account/AccountScreen";
import { CatalogScreen } from "./features/catalog/CatalogScreen";
import { ServiceDetailScreen } from "./features/catalog/ServiceDetailScreen";
import { SignInScreen } from "./features/auth/SignInScreen";
import { AddressScreen } from "./features/address/AddressScreen";
import { ConfirmScreen } from "./features/booking/ConfirmScreen";
import { LiveBookingScreen } from "./features/live/LiveBookingScreen";
import { useBookingDraft } from "./features/booking/draft.store";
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
  const hydrateSession = useSession((state) => state.hydrate);
  const hydratePreferences = usePreferences((state) => state.hydrate);
  const hydrateDraft = useBookingDraft((state) => state.hydrate);

  useEffect(() => {
    void hydrateSession();
    // Preferences carry the chosen language. Boot calls initI18n(detectBrowserLanguage()) because the
    // stored value cannot be read synchronously — without this hydrate, a customer who deliberately
    // picks Telugu is back in English on the next launch, and a setting that silently forgets is worse
    // than one that was never offered. useLanguage applies the value once it lands.
    void hydratePreferences();
    // The in-progress booking. It has to be read before /address or /confirm render, or a customer who
    // reloaded mid-flow is told they have no booking in progress when they do.
    void hydrateDraft();
  }, [hydrateSession, hydratePreferences, hydrateDraft]);

  return (
    <Routes>
      {/* Home IS the catalog in slice 1: there is no separate landing screen to justify a tab of its
          own, and an extra hop between the tab and the services helps nobody. /services is the same
          screen so a deep link into browsing works. */}
      <Route path={ROUTE_PATTERNS.home} element={<CatalogScreen />} />
      <Route path={ROUTE_PATTERNS.services} element={<CatalogScreen />} />
      <Route path={ROUTE_PATTERNS.service} element={<ServiceDetailScreen />} />
      <Route path={ROUTE_PATTERNS.signIn} element={<SignInScreen />} />

      {/* The tail of the funnel and the account tab need a customer; browsing does not. */}
      <Route
        path={ROUTE_PATTERNS.address}
        element={
          <RequireAuth>
            <AddressScreen />
          </RequireAuth>
        }
      />
      <Route
        path={ROUTE_PATTERNS.confirm}
        element={
          <RequireAuth>
            <ConfirmScreen />
          </RequireAuth>
        }
      />
      <Route
        path={ROUTE_PATTERNS.booking}
        element={
          <RequireAuth>
            <LiveBookingScreen />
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
      {/* NOT behind RequireAuth, unlike the rest of the tail. Choosing a language must not require an
          account — someone who cannot read English needs the language switch BEFORE they can get
          through sign-in. AccountScreen renders the anonymous variant when there is no session. */}
      <Route path={ROUTE_PATTERNS.account} element={<AccountScreen />} />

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
