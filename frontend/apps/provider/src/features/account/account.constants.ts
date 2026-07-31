import { supportedLanguages, type SupportedLanguage } from "@sethu/i18n";

/** Query key for the cash read — see account.api.ts/useAccount.ts. */
export const ACCOUNT_QUERY_KEYS = {
  cash: ["provider", "account", "cash"] as const,
} as const;

/**
 * How each language names ITSELF — never translated, and never the English name.
 *
 * Duplicated from apps/customer/src/features/account/account.constants.ts rather than promoted:
 * the same small constant living in two apps is the accepted cost this codebase already pays for
 * apps/provider/src/features/auth/auth.phone.ts (see that file's own comment) rather than adding a
 * shared package for a three-entry lookup. Promote to @sethu/i18n if a THIRD app ever needs it.
 *
 * Never localised: a technician whose phone is set to English but who reads Telugu is looking for
 * "తెలుగు", not the word "Telugu" — translating the options would strand exactly the reader who
 * needs this switch, because every option would render in the language they are trying to leave.
 */
export const LANGUAGE_NAMES: Readonly<Record<SupportedLanguage, string>> = {
  en: "English",
  hi: "हिन्दी",
  te: "తెలుగు",
};

/** The picker's options, derived from @sethu/i18n so a fourth language is one edit in the package. */
export const LANGUAGE_OPTIONS: readonly { code: SupportedLanguage; name: string }[] =
  supportedLanguages.map((code) => ({ code, name: LANGUAGE_NAMES[code] }));
