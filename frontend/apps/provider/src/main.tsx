import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router";
import { QueryClientProvider } from "@tanstack/react-query";
import { configureApiClient } from "@sethu/api-client";
import { stampPlatform } from "@sethu/core";
import { initI18n, detectBrowserLanguage } from "@sethu/i18n";

import App from "./App";
import { createProviderQueryClient } from "./lib/queryClient";
import { signOutAndUnregisterDevice } from "./lib/signOut";
import { useSession } from "./features/auth/session.store";
import "./index.css";

stampPlatform();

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

createRoot(rootElement).render(
  <StrictMode>
    <QueryClientProvider client={createProviderQueryClient()}>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
