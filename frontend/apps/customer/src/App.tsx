import { useEffect } from "react";
import { Route, Routes, useNavigate } from "react-router";
import { usePreferences, useSession, useStatusBarSync } from "@sethu/core";
import { useTranslation } from "@sethu/i18n";
import { AppBar, MobileShell } from "@sethu/ui-web";

import { Toaster } from "./components/states/Toaster";
import { AccountScreen } from "./features/account/AccountScreen";
import { CatalogScreen } from "./features/catalog/CatalogScreen";
import { ServiceDetailScreen } from "./features/catalog/ServiceDetailScreen";
import { SignInScreen } from "./features/auth/SignInScreen";
import { AddressScreen } from "./features/address/AddressScreen";
import { ConfirmScreen } from "./features/booking/ConfirmScreen";
import { CartScreen } from "./features/cart/CartScreen";
import { OrderPaymentScreen } from "./features/cart/OrderPaymentScreen";
import { HistoryScreen } from "./features/history/HistoryScreen";
import { LiveBookingScreen } from "./features/live/LiveBookingScreen";
import { PaymentScreen } from "./features/payment/PaymentScreen";
import { PushOptInPrompt } from "./features/push/PushOptInPrompt";
import { usePushNotificationListeners } from "./features/push/usePushNotificationListeners";
import { ReviewScreen } from "./features/review/ReviewScreen";
import { ProductDetailScreen } from "./features/store/ProductDetailScreen";
import { StoreScreen } from "./features/store/StoreScreen";
import { useBookingDraft } from "./features/booking/draft.store";
import { useCartStore } from "./queries/cart.store";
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
  const hydrateCart = useCartStore((state) => state.hydrate);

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
    // The persisted cart. Read before /cart renders, for the same reason — see
    // queries/cart.store.ts's own doc on why it evaporating on reload is a real complaint.
    void hydrateCart();
  }, [hydrateSession, hydratePreferences, hydrateDraft, hydrateCart]);

  // Every screen's AppBar sits on the same light surface — see @sethu/core's src/native/statusBar.ts
  // for why this is a hook (re-applies on resume, since the OS resets the tint on its own schedule).
  useStatusBarSync("light");

  // App-lifetime, not per-route — see features/push/usePushNotificationListeners.ts's own comment
  // on why this must not attach/detach on every navigation.
  usePushNotificationListeners();

  return (
    <>
      <Routes>
        {/* Home IS the catalog in slice 1: there is no separate landing screen to justify a tab of its
          own, and an extra hop between the tab and the services helps nobody. /services is the same
          screen so a deep link into browsing works. */}
        <Route path={ROUTE_PATTERNS.home} element={<CatalogScreen />} />
        <Route path={ROUTE_PATTERNS.services} element={<CatalogScreen />} />
        <Route path={ROUTE_PATTERNS.service} element={<ServiceDetailScreen />} />

        {/* The appliance store: browse + detail need no session, same reasoning as the service
          catalogue above — only checkout does (slice C2). */}
        <Route path={ROUTE_PATTERNS.store} element={<StoreScreen />} />
        <Route path={ROUTE_PATTERNS.product} element={<ProductDetailScreen />} />

        <Route path={ROUTE_PATTERNS.signIn} element={<SignInScreen />} />

        {/* Cart and checkout (slice C2) — the cart itself is client-side (queries/cart.store.ts)
          and needs no session to build, but checkout is role CUSTOMER only, so the whole screen
          sits behind RequireAuth: there is nothing useful to do on it signed out. */}
        <Route
          path={ROUTE_PATTERNS.cart}
          element={
            <RequireAuth>
              <CartScreen />
            </RequireAuth>
          }
        />
        <Route
          path={ROUTE_PATTERNS.orderPayment}
          element={
            <RequireAuth>
              <OrderPaymentScreen />
            </RequireAuth>
          }
        />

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
              {/* PushOptInPrompt composed HERE, not inside features/live: features must not import
                  sibling features, and App.tsx (the composition root) is what is allowed to see
                  both. See features/push/CLAUDE.md. */}
              <LiveBookingScreen notificationsBanner={<PushOptInPrompt />} />
            </RequireAuth>
          }
        />
        <Route
          path={ROUTE_PATTERNS.bookings}
          element={
            <RequireAuth>
              <HistoryScreen />
            </RequireAuth>
          }
        />
        <Route
          path={ROUTE_PATTERNS.payment}
          element={
            <RequireAuth>
              <PaymentScreen />
            </RequireAuth>
          }
        />
        <Route
          path={ROUTE_PATTERNS.review}
          element={
            <RequireAuth>
              <ReviewScreen />
            </RequireAuth>
          }
        />
        {/* NOT behind RequireAuth, unlike the rest of the tail. Choosing a language must not require an
          account — someone who cannot read English needs the language switch BEFORE they can get
          through sign-in. AccountScreen renders the anonymous variant when there is no session. */}
        <Route path={ROUTE_PATTERNS.account} element={<AccountScreen />} />

        <Route path={ROUTE_PATTERNS.notFound} element={<NotFoundScreen />} />
      </Routes>

      {/* Outside the routes so a toast survives a navigation — a write that fails as the screen changes
          is exactly when the customer needs to be told. */}
      <Toaster />
    </>
  );
}

function NotFoundScreen() {
  const { t } = useTranslation("common");
  const navigate = useNavigate();
  return (
    <MobileShell
      appBar={
        <AppBar
          title={t("notFound.title")}
          showBack
          backLabel={t("actions.back")}
          onBack={() => void navigate(-1)}
        />
      }
    >
      <div className="flex flex-col items-center gap-2 px-6 py-16 text-center">
        <p className="text-base font-semibold text-ink">{t("notFound.title")}</p>
        <p className="max-w-xs text-sm text-muted">{t("notFound.subtitle")}</p>
      </div>
    </MobileShell>
  );
}
