import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { configureApiClient } from "@sethu/api-client";
import { stampPlatform } from "@sethu/core";
import { initI18n, detectBrowserLanguage } from "@sethu/i18n";

import App from "./App";
import { currentJobToken } from "./lib/jobToken";
import "./index.css";

stampPlatform();

// THE TOKEN COMES FROM THE URL, not from the session store.
//
// Slice 1's technician has no account and no login: the SMS link is the entire credential. `getToken` is
// read per request from the current path, so nothing is persisted and closing the tab genuinely ends the
// session — which matters because this link is routinely opened on a borrowed phone.
//
// This is also why the job page is its own app rather than a route in apps/customer. configureApiClient
// installs a MODULE-LEVEL interceptor; a job route inside the customer bundle would have to reassign that
// shared global to swap a session token for a URL token, which is precisely the shape that attaches the
// wrong bearer to the wrong request.
configureApiClient({
  baseUrl: import.meta.env.VITE_API_URL ?? "http://localhost:8090",
  getToken: () => currentJobToken(),
});

initI18n(detectBrowserLanguage());

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // A job link does not expire under the technician mid-visit; a 401 here means the job was
      // reassigned. Retrying that repeatedly only delays telling them.
      retry: 1,
      // The technician backgrounds this constantly — to call the customer, to read the SMS again. Coming
      // back is exactly when the job state is worth re-reading.
      refetchOnWindowFocus: true,
    },
    mutations: { retry: false },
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
