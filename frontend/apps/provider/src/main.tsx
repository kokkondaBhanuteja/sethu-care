import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router";
import { QueryClientProvider } from "@tanstack/react-query";
import { configureApiClient } from "@sethu/api-client";
import { configureNativeKeyboard, registerAndroidBackButton, stampPlatform } from "@sethu/core";
import { initI18n, detectBrowserLanguage } from "@sethu/i18n";

import App from "./App";
import { createProviderQueryClient } from "./lib/queryClient";
import { signOutAndUnregisterDevice } from "./lib/signOut";
import { showToast } from "./lib/toast/toastStore";
import { useSession } from "./features/auth/session.store";
import "./index.css";

stampPlatform();

// Android only, and only ever registered once: see @sethu/core's src/native/CLAUDE.md. With no
// listener at all, Android's own back button exits the app unassisted from ANY screen — a
// technician tapping back to close the OTP sheet mid-job would lose the whole app.
registerAndroidBackButton();

// The runtime half of the OTP-field-under-the-keyboard fix; capacitor.config.ts's `resize: "native"`
// is the declarative half applied at cold start.
void configureNativeKeyboard();

// ONE CREDENTIAL. Slice 1 read the token from the URL because the SMS link was the entire
// credential; phone+OTP sign-in replaced that as the routine flow, so there is now exactly one
// credential for it — the session store's token — and no path-sniffing anywhere. (The `/j/:token`
// break-glass route is the one deliberate exception, and it carries no session to protect — see
// src/lib/jobToken.ts.)
//
// That is not a simplification for its own sake. A getToken() that inspected location.pathname
// raced with in-flight requests: this interceptor is MODULE-LEVEL and TanStack Query does not
// cancel background refetches on navigation, so a request dispatched just before a route change
// could have its token resolved after it — attaching a job token to /me/jobs, 401ing, and signing
// the technician out through an unrelated navigation.
configureApiClient({
  baseUrl: import.meta.env.VITE_API_URL ?? "http://localhost:8090",
  getToken: () => useSession.getState().token,
  // A 401 clears the session and RequireSession lands the technician on sign-in. It does NOT clear
  // anything for the break-glass job link, which carries no session to clear.
  //
  // Routed through signOutAndUnregisterDevice rather than useSession.getState().signOut() directly
  // so a forced sign-out unregisters this device's push token the same way a deliberate one will —
  // best-effort here, since the session token a 401 just proved invalid is unlikely to authorize
  // the unregister call either.
  onUnauthorized: () => void signOutAndUnregisterDevice(),
});

initI18n(detectBrowserLanguage());

const rootElement = document.getElementById("root");
if (!rootElement) throw new Error("index.html is missing the #root mount point.");

const queryClient = createProviderQueryClient({
  // A failed READ renders in place through QueryBoundary. A failed WRITE — the availability switch,
  // first — has no such home, since the screen looks exactly as it did; the toast is keyed off the
  // CODE, never `error.message` (the server's raw English statusText), the same rule
  // lib/errorCopy.ts states for every other surface in this app.
  onMutationError: (error) => showToast(error.code),
});

createRoot(rootElement).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
