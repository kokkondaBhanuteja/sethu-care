/// <reference types="vite/client" />

/**
 * Injected by vite.config.ts from package.json — see lib/env.ts APP_BUILD.
 *
 * TWO PLACES DEFINE THIS. `vite.config.ts` for the app, and `.storybook/main.ts` for the catalog.
 * Storybook does not inherit the app's `define`, so a story that imports lib/env.ts crashes with
 * "__APP_VERSION__ is not defined" unless both carry it. Change one, change the other.
 */
declare const __APP_VERSION__: string;

// Declaring the app's own variables narrows them from vite/client's index signature, so lib/env.ts
// reads real types instead of `any`. Add a variable here and in .env.example together — never read a
// VITE_* name that is not declared.
//
// There is no VITE_USE_MOCKS here on purpose: this app has no mock transport (see lib/env.ts).
interface ImportMetaEnv {
  /** Backend base URL. Falls back to the local Go API when unset. */
  readonly VITE_API_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
