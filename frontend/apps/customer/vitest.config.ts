import { defineConfig } from "vitest/config";

// Vitest gets its own config rather than a `test` key on vite.config.ts, mirroring
// apps/provider/vitest.config.ts and apps/admin/vitest.config.ts. Node environment by default (most
// of this app's early tests would be pure functions/module wiring); a test that renders a hook or
// component opts into jsdom per-file via a `// @vitest-environment jsdom` comment, same as
// apps/provider's push-permission tests.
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
