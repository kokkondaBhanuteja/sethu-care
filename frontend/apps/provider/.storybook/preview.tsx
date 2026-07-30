import { useEffect } from "react";
import { MemoryRouter } from "react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Preview } from "@storybook/react-vite";
import { initI18n, useTranslation } from "@sethu/i18n";

import "./preview.css";

initI18n("en");

// The `jobs` namespace has REAL hi/te translations, so this toolbar is a genuine review of the
// technician's experience in all three languages — unlike `live`, which still ships placeholders.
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
  parameters: { layout: "centered", backgrounds: { disable: true } },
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
    (Story) => {
      const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      return (
        <QueryClientProvider client={queryClient}>
          <Story />
        </QueryClientProvider>
      );
    },
    (Story) => (
      <MemoryRouter initialEntries={["/j/jt_example"]}>
        <Story />
      </MemoryRouter>
    ),
    (Story, context) => (
      <LocaleGate locale={String(context.globals.locale ?? "en")}>
        <Story />
      </LocaleGate>
    ),
  ],
};

export default preview;
