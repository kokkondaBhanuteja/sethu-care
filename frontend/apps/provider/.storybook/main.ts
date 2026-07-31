import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { StorybookConfig } from "@storybook/react-vite";
import tailwindcss from "@tailwindcss/vite";

const { version } = JSON.parse(
  readFileSync(fileURLToPath(new URL("../package.json", import.meta.url)), "utf8"),
) as { version: string };

const config: StorybookConfig = {
  framework: { name: "@storybook/react-vite", options: {} },
  stories: ["../src/**/*.stories.tsx"],
  viteFinal: (viteConfig) => {
    viteConfig.plugins = [...(viteConfig.plugins ?? []), tailwindcss()];
    // src/lib/env.ts (Task 11's APP_BUILD) now exists in this tree and reads this constant, even
    // though AccountBody.stories.tsx takes `versionLabel` as a plain arg rather than importing it —
    // the customer app learned the hard way that Storybook does not inherit vite.config.ts's own
    // `define`, so this stays defined here too in case any future story imports lib/env.ts directly,
    // rather than waiting for a crash that reads like a broken story instead of a missing build flag.
    viteConfig.define = {
      ...(viteConfig.define ?? {}),
      __APP_VERSION__: JSON.stringify(version),
    };
    return viteConfig;
  },
};

export default config;
