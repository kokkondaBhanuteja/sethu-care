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
    // Defined even though nothing here reads it yet — the customer app learned this the hard way, and a
    // future lib/env.ts in this tree would otherwise crash every story with a message that reads like a
    // broken story rather than a missing build flag.
    viteConfig.define = {
      ...(viteConfig.define ?? {}),
      __APP_VERSION__: JSON.stringify(version),
    };
    return viteConfig;
  },
};

export default config;
