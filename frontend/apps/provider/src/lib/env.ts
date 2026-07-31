// The single place `import.meta.env` is read in this app. Everything else imports `APP_BUILD` from
// here, so a missing or renamed build variable is one compile error rather than a runtime surprise
// on the account screen.
//
// Mirrors apps/customer/src/lib/env.ts exactly. `__APP_VERSION__` is injected by vite.config.ts from
// package.json at build time, NOT a VITE_ variable — a release cannot ship mislabelled because
// someone forgot to set one. See vite-env.d.ts for the declaration and .storybook/main.ts, which
// defines the same constant a second time (Storybook does not inherit vite.config.ts's `define`).

/** The build stamp the account screen shows, quietly, at the bottom — so a support call can ask a
 *  technician to read it out. */
export const APP_BUILD = {
  version: __APP_VERSION__,
  label: import.meta.env.DEV
    ? `v${__APP_VERSION__} · Development`
    : `v${__APP_VERSION__} · Production`,
} as const;
