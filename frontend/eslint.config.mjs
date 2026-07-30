// Flat ESLint config for the whole mobile workspace. Fast (non-type-aware) TypeScript linting plus
// prettier-compat (formatting is Prettier's job, not ESLint's). Generated code and build output are
// ignored. Run with `pnpm lint`.
import js from "@eslint/js";
import tseslint from "typescript-eslint";
import prettier from "eslint-config-prettier";

export default tseslint.config(
  {
    ignores: [
      "**/node_modules/**",
      "**/.next/**",
      "**/out/**",
      "**/ios/**",
      "**/android/**",
      "**/.turbo/**",
      "**/dist/**",
      "**/dist-e2e*/**",
      // Storybook's build output. Gitignored, but `pnpm build-storybook` is part of the review gate,
      // so once anyone runs it `pnpm lint` starts reporting hundreds of errors in minified bundles
      // and drowns the real ones.
      "**/storybook-static/**",
      "**/playwright-report/**",
      "**/test-results/**",
      "**/web-build/**",
      "**/ios/**",
      "**/android/**",
      "**/src/generated/**",
      "**/*.gen.ts",
      "**/expo-env.d.ts",
      "**/next-env.d.ts",
      "**/nativewind-env.d.ts",
      "**/babel.config.js",
      "**/metro.config.js",
      "**/*.config.js",
      "**/tailwind-preset.js",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      "@typescript-eslint/no-unused-vars": [
        "warn",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
      "@typescript-eslint/no-explicit-any": "warn",
    },
  },
  {
    // Node utility scripts (e.g. scripts/check-i18n.mjs) run under Node, not RN/browser — give them
    // the Node globals so process/console/URL aren't flagged as undefined.
    files: ["scripts/**/*.{js,mjs}"],
    languageOptions: {
      globals: { process: "readonly", console: "readonly", URL: "readonly" },
    },
  },
  prettier,
);
