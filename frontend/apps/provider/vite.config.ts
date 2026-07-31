import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// The version the account screen displays comes from package.json at build time rather than a
// VITE_ variable, so a release can never ship mislabelled because someone forgot to set one.
// Mirrors apps/customer/vite.config.ts — see src/vite-env.d.ts and .storybook/main.ts, which both
// must carry the same define (Storybook does not inherit this file's `define`).
const { version } = JSON.parse(
  readFileSync(fileURLToPath(new URL("./package.json", import.meta.url)), "utf8"),
) as { version: string };

export default defineConfig({
  plugins: [react(), tailwindcss()],
  define: {
    __APP_VERSION__: JSON.stringify(version),
  },
});
