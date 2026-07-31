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

// Split the heavy, rarely-changing vendor code out of the app chunk, mirroring
// apps/customer/vite.config.ts and apps/admin/vite.config.ts — without this the whole app (react,
// react-router, @tanstack/react-query, every feature) shipped as one chunk, which is how first paint
// ended up above admin's 146 KB gzip precedent (docs/admin-console-status.md) despite this being the
// smaller app.
function vendorChunk(id: string): string | undefined {
  if (!id.includes("node_modules")) return undefined;
  if (/[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/.test(id)) return "react";
  if (/[\\/]node_modules[\\/]react-router/.test(id)) return "router";
  if (/[\\/]node_modules[\\/]@tanstack/.test(id)) return "query";
  return undefined;
}

export default defineConfig({
  plugins: [react(), tailwindcss()],
  define: {
    // ALSO defined in .storybook/main.ts — Storybook does not inherit this. See vite-env.d.ts.
    __APP_VERSION__: JSON.stringify(version),
  },
  build: {
    // Lower than Vite's 500kB default: this runs in a WebView on a mid-range phone over mobile data,
    // and a warning that only fires at half a megabyte fires too late to act on.
    chunkSizeWarningLimit: 300,
    rollupOptions: {
      output: { manualChunks: vendorChunk },
    },
  },
});
