import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router";
import { QueryClientProvider } from "@tanstack/react-query";
import { configureApiClient } from "@sethu/api-client";
import {
  configureNativeKeyboard,
  deleteToken,
  getSessionToken,
  registerAndroidBackButton,
  stampPlatform,
} from "@sethu/core";
import { initI18n, detectBrowserLanguage } from "@sethu/i18n";

import App from "./App";
import { env } from "./lib/env";
import { createQueryClient } from "./lib/query/queryClient";
import { showToast } from "./lib/toast/toastStore";
import "./index.css";

// Stamp <html data-platform> before first paint so each platform gets its native chrome on the very
// first frame — no flash of the neutral web bar.
stampPlatform();

// Android only, and only ever registered once: see @sethu/core's src/native/CLAUDE.md. With no
// listener at all, Android's own back button exits the app unassisted from ANY screen.
registerAndroidBackButton();

// The runtime half of the sign-in phone/OTP-field-under-the-keyboard fix; capacitor.config.ts's
// `resize: "native"` is the declarative half applied at cold start.
void configureNativeKeyboard();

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
    // A failed READ renders in place through QueryBoundary. A failed WRITE has no such home — the
    // screen looks exactly as it did — so without this the customer taps Confirm, sees nothing happen,
    // and taps it again.
    //
    // The CODE, never the message: normalizeError fills message from the server's statusText when there
    // is one, and this app ships in three languages. The toast translates the code itself.
    showToast(error.code);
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
