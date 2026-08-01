// Emits the Tailwind / NativeWind preset (`../tailwind-preset.js`) from primitives.ts — the same
// colour/radius/spacing/type ramp as the CSS `@theme`, as utility-class config for consumers that
// still take a JS preset (the `@sethu/tokens/tailwind-preset` export). Run via
// `pnpm --filter @sethu/tokens run generate:tailwind-preset`; CI diffs the output (drift guard via
// `check:tailwind-preset`) — the same discipline generate-css.ts already applies to tokens.css.
//
// Runs directly under Node >=22.6 type-stripping (`node --experimental-strip-types`); no build step.

import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import * as prettier from "prettier";

import { color, fontFamily, radius, space, typography } from "./primitives.ts";

const outputPath = join(dirname(fileURLToPath(import.meta.url)), "../tailwind-preset.js");

function kebab(name: string): string {
  return name.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();
}

function colorEntries(): string {
  return Object.entries(color)
    .map(([tokenName, hexValue]) => `"${kebab(tokenName)}": ${JSON.stringify(hexValue)},`)
    .join("\n");
}

function radiusEntries(): string {
  return Object.entries(radius)
    .map(([tokenName, pixelValue]) => `"${tokenName}": ${JSON.stringify(`${pixelValue}px`)},`)
    .join("\n");
}

function spacingEntries(): string {
  return Object.entries(space)
    .map(
      ([tokenName, pixelValue]) => `"${kebab(tokenName)}": ${JSON.stringify(`${pixelValue}px`)},`,
    )
    .join("\n");
}

function fontFamilyEntries(): string {
  return Object.entries(fontFamily)
    .map(([tokenName, familyName]) => `"${tokenName}": [${JSON.stringify(familyName)}],`)
    .join("\n");
}

function fontSizeEntries(): string {
  return Object.entries(typography)
    .map(([tokenName, scale]) => {
      const fields = [`lineHeight: ${JSON.stringify(`${scale.lineHeight}`)}`];
      if ("letterSpacing" in scale && scale.letterSpacing) {
        fields.push(`letterSpacing: ${JSON.stringify(`${scale.letterSpacing}em`)}`);
      }
      fields.push(`fontWeight: ${JSON.stringify(scale.fontWeight)}`);
      return `"${kebab(tokenName)}": [${JSON.stringify(`${scale.fontSize}px`)}, { ${fields.join(", ")} }],`;
    })
    .join("\n");
}

const source = `
// Tailwind / NativeWind preset — GENERATED from @sethu/tokens (src/primitives.ts). DO NOT EDIT.
// Regenerate: pnpm --filter @sethu/tokens run generate:tailwind-preset
// Shared by both RN apps (NativeWind) and web (Tailwind) consumers that take a JS preset rather
// than the generated CSS \`@theme\` (see generate-css.ts). Class names (\`bg-primary\`,
// \`text-on-surface\`, \`rounded-card\`, \`px-mobile-margin\`, \`text-body-md\`) mirror the primitive
// token names. Changing a value here means editing primitives.ts and regenerating — never this file.

/** @type {import('tailwindcss').Config} */
module.exports = {
  darkMode: "class",
  theme: {
    extend: {
      colors: {
        ${colorEntries()}
      },
      borderRadius: {
        ${radiusEntries()}
      },
      spacing: {
        ${spacingEntries()}
      },
      fontFamily: {
        ${fontFamilyEntries()}
      },
      fontSize: {
        ${fontSizeEntries()}
      },
    },
  },
};
`;

const resolvedConfig = (await prettier.resolveConfig(outputPath)) ?? {};
const formattedSource = await prettier.format(source, {
  ...resolvedConfig,
  parser: "babel",
  filepath: outputPath,
});

writeFileSync(outputPath, formattedSource);
console.log(`tailwind-preset.js written: ${outputPath}`);
