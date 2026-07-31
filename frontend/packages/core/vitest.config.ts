import { defineConfig } from "vitest/config";

// Node environment, not jsdom: this package compiles with `lib: ["ESNext"]` and `types: []` on
// purpose (see CLAUDE.md) so it stays usable from a non-DOM environment, and its only test so far
// (createBackHandlerStack) is a pure function with nothing to render — mirrors
// apps/provider/vitest.config.ts's own reasoning.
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
