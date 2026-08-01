import { useEffect } from "react";
import { MemoryRouter } from "react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Preview } from "@storybook/react-vite";
import { initI18n, useTranslation } from "@sethu/i18n";

import "./preview.css";

// Storybook is this app's design review surface, so the decorators here have to supply everything a
// screen needs to render truthfully — i18n, a router, a query client, and a phone-sized frame.
// A story that needs a provider the app has but the catalog does not is a story that cannot be
// reviewed, and reviewing is the whole point.

initI18n("en");

/** The 390×844 frame is a real device (iPhone 14/15), not a round number. */
const VIEWPORT = { width: 390, height: 844 };

/**
 * A story can override the frame via `parameters.frame` — e.g. `{ width: 1280, height: 900 }` to
 * review a responsive layout at a desktop breakpoint. Every story that does not set this keeps the
 * unchanged 390×844 phone frame below, so this is additive: no existing story's canvas moves.
 */
interface FrameOverride {
  width: number;
  height: number;
}

/** Locale switching lives in the toolbar because otherwise hi/te are never actually looked at. */
const LOCALES = [
  { value: "en", title: "English" },
  { value: "hi", title: "हिन्दी" },
  { value: "te", title: "తెలుగు" },
] as const;

function LocaleGate({ locale, children }: { locale: string; children: React.ReactNode }) {
  const { i18n } = useTranslation();

  useEffect(() => {
    if (i18n.language !== locale) void i18n.changeLanguage(locale);
  }, [i18n, locale]);

  return <>{children}</>;
}

const preview: Preview = {
  parameters: {
    layout: "centered",
    backgrounds: { disable: true },
  },

  globalTypes: {
    locale: {
      description: "Locale",
      toolbar: {
        icon: "globe",
        items: LOCALES.map((entry) => ({ value: entry.value, title: entry.title })),
        dynamicTitle: true,
      },
    },
  },
  initialGlobals: { locale: "en" },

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

    // MemoryRouter, because every screen contains a Link or a NavLink and would otherwise throw. Memory
    // rather than Browser so a story cannot change Storybook's own URL and lose the reviewer's place.
    (Story) => (
      <MemoryRouter initialEntries={["/"]}>
        <Story />
      </MemoryRouter>
    ),

    (Story, context) => (
      <LocaleGate locale={String(context.globals.locale ?? "en")}>
        <Story />
      </LocaleGate>
    ),

    // The device frame. Fixed height, not min-height, on purpose: a shell whose scroll region can grow
    // forever hides exactly the bug this frame exists to reveal — chrome pushed off-screen by content
    // that does not fit. `context.parameters.frame` lets one story request a wider box (a responsive
    // layout reviewed at a desktop breakpoint) without touching every other story's canvas.
    (Story, context) => {
      const frame = (context.parameters.frame as FrameOverride | undefined) ?? VIEWPORT;
      return (
        <div
          className="overflow-hidden rounded-2xl border border-border bg-canvas shadow-lifted"
          style={{ width: frame.width, height: frame.height }}
        >
          <Story />
        </div>
      );
    },
  ],
};

export default preview;
