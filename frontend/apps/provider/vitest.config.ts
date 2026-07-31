import { defineConfig } from "vitest/config";

// Vitest gets its own config rather than a `test` key on vite.config.ts, mirroring
// apps/admin/vitest.config.ts. Node environment (not jsdom): this app's tests are pure functions and
// module-level client wiring (auth.api.map, jobToken, job.api's break-glass credential test) with no
// DOM to render against; a future component test upgrades this the same way apps/admin did.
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
