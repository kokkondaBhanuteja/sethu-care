import { useCallback, useEffect } from "react";
import { usePreferences } from "@sethu/core";
import {
  isSupportedLanguage,
  loadLanguage,
  useTranslation,
  type SupportedLanguage,
} from "@sethu/i18n";

// Mirrors apps/customer/src/features/account/useLanguage.ts exactly — duplicated rather than
// promoted for the same reason account.constants.ts's LANGUAGE_NAMES is (see that file's comment):
// a small, app-agnostic hook is a cheap duplication compared to standing up a shared package for one
// consumer pair. Promote to @sethu/i18n if a third app needs this exact binding.

export interface LanguageControl {
  /** The language in effect right now, as i18n sees it. */
  current: SupportedLanguage;
  /** Switch language, apply it immediately, and remember it across launches. */
  change: (next: SupportedLanguage) => void;
}

/**
 * Binds the stored language preference to i18n, in both directions.
 *
 * THE BUG THIS FIXES. `main.tsx` calls `initI18n(detectBrowserLanguage())`, which reads the device,
 * not the technician's choice. On its own that means someone who deliberately picks Telugu, closes
 * the app and reopens it is back in English — the setting appears to work and then silently
 * forgets, which is worse than never offering it. Preferences hydrate asynchronously, so the stored
 * value cannot be known at `initI18n` time; the effect below applies it as soon as it arrives.
 *
 * `language: null` means "not read yet" and is deliberately distinguished from "no preference
 * stored": applying the detected language over a stored one on every boot is exactly the bug.
 */
export function useLanguage(): LanguageControl {
  const { i18n } = useTranslation();
  const stored = usePreferences((state) => state.language);
  const setLanguage = usePreferences((state) => state.setLanguage);

  useEffect(() => {
    if (!stored || !isSupportedLanguage(stored)) return;
    if (i18n.language === stored) return;
    // loadLanguage before changeLanguage: hi and te are lazily-loaded bundles, and switching to one
    // that has not arrived yet renders raw key paths ("account.title") for a frame or two.
    void loadLanguage(stored).then(() => i18n.changeLanguage(stored));
  }, [i18n, stored]);

  const change = useCallback(
    (next: SupportedLanguage) => {
      // Persist first so the choice survives even if the bundle fetch fails on a bad connection —
      // the next launch then gets it right rather than silently reverting.
      setLanguage(next);
      void loadLanguage(next).then(() => i18n.changeLanguage(next));
    },
    [i18n, setLanguage],
  );

  const current = isSupportedLanguage(i18n.language) ? i18n.language : "en";
  return { current, change };
}
