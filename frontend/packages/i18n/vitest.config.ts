import { defineConfig } from "vitest/config";

// Node environment, not jsdom: `translate()` (config.ts) wraps the i18next singleton directly and
// needs nothing from a DOM — mirrors packages/core/vitest.config.ts's own reasoning. This package
// had no test infrastructure before Task 17; added alongside `translate()`, its first testable
// non-hook logic.
export default defineConfig({
  test: {
    environment: "node",
    globals: false,
    include: ["src/**/*.test.{ts,tsx}"],
    exclude: ["node_modules/**", "dist/**"],
    restoreMocks: true,
    clearMocks: true,
  },
});
