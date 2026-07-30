import { supportedLanguages, type SupportedLanguage } from "@sethu/i18n";

/**
 * How each language names ITSELF. Never translated, and never the English name.
 *
 * This is the one list in the product that must not go through `t()`. Someone whose phone is in
 * English but who reads Telugu is looking for "తెలుగు", not for the word "Telugu" — and if the
 * labels were localised, a customer stuck in a language they cannot read would have no way back,
 * because every option would be rendered in the language they are trying to leave.
 */
export const LANGUAGE_NAMES: Readonly<Record<SupportedLanguage, string>> = {
  en: "English",
  hi: "हिन्दी",
  te: "తెలుగు",
};

/**
 * The picker's options, derived from @sethu/i18n rather than re-listed here, so adding a fourth
 * language is one edit in the package and this screen follows automatically.
 */
export const LANGUAGE_OPTIONS: readonly { code: SupportedLanguage; name: string }[] =
  supportedLanguages.map((code) => ({ code, name: LANGUAGE_NAMES[code] }));
