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

    // THIS DEFINE IS NOT OPTIONAL and is not inherited from vite.config.ts. Storybook builds with its
    // own Vite config, so without repeating it here every story that transitively imports lib/env.ts
    // — which is most of them, since env is read at boot — dies at runtime with
    // "__APP_VERSION__ is not defined". The failure looks like a broken story rather than a missing
    // build flag, which is why it is worth the comment (apps/customer's .storybook/main.ts hit this
    // first; apps/provider's and this one repeat the fix rather than the mistake).
    viteConfig.define = {
      ...(viteConfig.define ?? {}),
      __APP_VERSION__: JSON.stringify(version),
    };
    return viteConfig;
  },
};

export default config;
