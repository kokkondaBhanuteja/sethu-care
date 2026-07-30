import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router";
import { QueryClientProvider } from "@tanstack/react-query";
import { configureApiClient } from "@sethu/api-client";
import { deleteToken, getSessionToken, stampPlatform } from "@sethu/core";
import { initI18n, detectBrowserLanguage } from "@sethu/i18n";

import App from "./App";
import { env } from "./lib/env";
import { createQueryClient } from "./lib/query/queryClient";
import "./index.css";

// Stamp <html data-platform> before first paint so each platform gets its native chrome on the very
// first frame — no flash of the neutral web bar.
stampPlatform();

// One-time boot wiring: API base URL, bearer token from the session store, session teardown on 401,
// and i18n at the browser/WebView language.
configureApiClient({
  baseUrl: env.apiUrl,
  getToken: async () => getSessionToken(),
  // Fires on ANY 401. Clearing the token here — on the one interceptor every request passes through —
  // is what stops an expired session from showing empty screens instead of a sign-in prompt.
  //
  // It only clears; it does not navigate. Routing lives inside the router, which cannot be reached
  // from module scope, and the auth guard already sends a tokenless customer to sign-in with the
  // route they wanted. Redirecting from here would also yank someone browsing the catalog
  // anonymously, which needs no session at all.
  onUnauthorized: () => {
    void deleteToken();
  },
});

initI18n(detectBrowserLanguage());

const queryClient = createQueryClient({
  onMutationError: (error) => {
    // TODO(F2): route this to the toast surface once the shell has one. Logging beats swallowing —
    // a failed write with no feedback anywhere is the worst option, and this at least makes it
    // visible in dev rather than silently lost.
    console.error("mutation failed", error.code, error.message);
  },
});

const rootElement = document.getElementById("root");
if (!rootElement) throw new Error("index.html is missing the #root mount point.");

createRoot(rootElement).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
