// The single place `import.meta.env` is read. Everything else imports `env` from here, so a
// missing or renamed variable is one compile error rather than a runtime surprise on a screen.

/** Deterministic mock behaviours, so every §4.10 screen state is reachable in dev without a backend. */
export const MOCK_MODES = {
  normal: "normal",
  /** Every mock read rejects — exercises the error + retry state. */
  error: "error",
  /** Every mock read resolves to zero rows — exercises the empty state. */
  empty: "empty",
  /** Mock reads take 3s — exercises skeletons and in-flight affordances. */
  slow: "slow",
} as const;

export type MockMode = (typeof MOCK_MODES)[keyof typeof MOCK_MODES];

function readMockMode(raw: string | undefined): MockMode {
  const candidate = raw ?? MOCK_MODES.normal;
  return isMockMode(candidate) ? candidate : MOCK_MODES.normal;
}

function isMockMode(value: string): value is MockMode {
  return Object.values(MOCK_MODES).includes(value as MockMode);
}

/**
 * The build stamp the sidebar and the Help screen show. Version and build number come from the
 * package at build time; the environment label is derived rather than configured, so a production
 * bundle can never be mislabelled by a forgotten variable.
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
  /** Mocks are the default for a standalone dev run; a live stack flips VITE_USE_MOCKS=false. */
  useMocks: (import.meta.env.VITE_USE_MOCKS ?? "true") === "true",
  mockMode: readMockMode(import.meta.env.VITE_MOCK_MODE),
  isDev: import.meta.env.DEV,
} as const;

/**
 * Whether the Support Tickets section has real data behind it.
 *
 * Tickets is drawn and fully built, but there is no ticket table, domain service or intake flow
 * anywhere in the system, and `/ops/tickets*` answers 501 — so `tickets.api.ts` reads the mock on
 * every branch. With mocks off that would put invented threads in front of an operator and let
 * Reply report that a real customer had been answered, so the section shows the coming-soon
 * placeholder instead. Customers and Analytics used to be gated the same way; both now run on real
 * endpoints (`internal/customerops`, `internal/ops/analytics.go`).
 *
 * Building the ticket subsystem is what retires this flag.
 */
export const TICKETS_BACKED = env.useMocks;
