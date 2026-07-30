// The single place `import.meta.env` is read. Everything else imports `env` from here, so a missing
// or renamed variable is one compile error rather than a runtime surprise on a screen.
//
// DELIBERATELY NO MOCK MODE. The console has `useMocks` because it was built against a backend that
// did not exist yet; this app is built against endpoints that do. A mock branch here would mean
// every screen carrying two data paths, only one of which a customer ever runs — and the mock is
// the one that always works, so it is the one that hides breakage. Storybook covers the visual
// states instead, from fixtures, without a transport.

/**
 * The build stamp the account screen shows. Version comes from package.json at build time, not from
 * a VITE_ variable, so a release cannot ship mislabelled because someone forgot to set one.
 */
export const APP_BUILD = {
  version: __APP_VERSION__,
  label: import.meta.env.DEV
    ? `v${__APP_VERSION__} · Development`
    : `v${__APP_VERSION__} · Production`,
} as const;

export const env = {
  /** Local Go API default matches backend/.env.example's ADDR=:8090. */
  apiUrl: import.meta.env.VITE_API_URL ?? "http://localhost:8090",
  isDev: import.meta.env.DEV,
} as const;
