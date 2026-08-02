import { MemoryRouter } from "react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Preview } from "@storybook/react-vite";
import { initI18n } from "@sethu/i18n";

import "./preview.css";

// Storybook is this app's design review surface, so the decorators here have to supply everything a
// screen needs to render truthfully — i18n, a router, a query client. See apps/customer/CLAUDE.md's
// "Storybook is the design review surface" section for the two traps this config avoids repeating
// (the __APP_VERSION__ define in main.ts, and .storybook in tsconfig.json's include).
//
// TWO DELIBERATE DIFFERENCES FROM apps/customer AND apps/provider — this is not "the same config,
// pasted": copying their decorators wholesale would silently reopen decisions this console made on
// purpose.
//
// 1. NO locale toolbar. The console is English-only BY SPEC (Admin spec §4.7: "UI language is
//    English") — unlike the two consumer apps, which ship hi/te and use the toolbar precisely so
//    those locales get looked at. Every string still goes through @sethu/i18n (so the key sets stay
//    complete against the day this changes), but there is no second language to review here, so the
//    toolbar to switch to one would be dead chrome.
// 2. NO fixed device frame. `apps/customer`'s 390×844 phone frame exists because that app is a
//    single responsive surface reviewed at one physical size. This console has a RECORDED "two
//    shells, never one squeezed" rule instead (root admin CLAUDE.md rule 1): MobileShell and
//    DesktopShell are separate components/files, and the surfaces worth storying here first — the
//    subscription dialogs, the product screens — are Modal-centred or desktop-only by product rule
//    (`features/products/CLAUDE.md`). Forcing every story into a phone-sized box would misrepresent
//    them. A future MobileShell/DesktopShell-pair story can set its own `parameters.viewport` (the
//    Storybook toolbar's built-in viewport addon) per story instead of a global frame.

initI18n("en");

const preview: Preview = {
  parameters: {
    layout: "padded",
    backgrounds: { disable: true },
  },

  decorators: [
    // A FRESH QueryClient per story. A shared one leaks cached data and retry state between stories,
    // so a story reviewed after an error story silently inherits its cache and shows the wrong state.
    (Story) => {
      const queryClient = new QueryClient({
        defaultOptions: {
          // Retries in a catalog mean a story that is meant to show the error state sits in a spinner
          // for two round trips first.
          queries: { retry: false },
        },
      });
      return (
        <QueryClientProvider client={queryClient}>
          <Story />
        </QueryClientProvider>
      );
    },

    // MemoryRouter, because several screens here (ProductsListDesktop, the customer profile links)
    // call useNavigate()/useNavLink and would otherwise throw. Memory rather than Browser so a story
    // cannot change Storybook's own URL and lose the reviewer's place.
    (Story) => (
      <MemoryRouter initialEntries={["/"]}>
        <Story />
      </MemoryRouter>
    ),
  ],
};

export default preview;
