import { afterEach, beforeAll, describe, expect, it } from "vitest";

import { initI18n, loadLanguage, translate } from "./config";

// translate() is the one non-hook escape hatch this package exposes (Task 17): code that cannot
// call useTranslation() (a MutationCache.onError hook built at module scope) still needs its
// result to reflect whatever locale is ACTIVE right now — not a language resolved once and reused.
// A component using useTranslation() gets that for free (it re-renders on a language change);
// translate() has no such safety net, so the risk has to be checked directly rather than assumed.
describe("translate", () => {
  beforeAll(() => {
    initI18n("en");
  });

  afterEach(async () => {
    // i18next is a process-global singleton — leave it as this suite found it for the next test.
    await loadLanguage("en");
  });

  it("resolves against the current i18n.language", () => {
    expect(translate("errors.network")).toBe("No internet connection.");
  });

  it("picks up a language change between two calls — proves it is not a stale cached language", async () => {
    // Would fail if translate() ever captured `i18n.language` once (e.g. via a memoised `t`
    // resolved at import time) instead of reading the live instance on every call.
    const beforeSwitch = translate("errors.network");
    expect(beforeSwitch).toBe("No internet connection.");

    await loadLanguage("hi");
    const afterSwitch = translate("errors.network");

    expect(afterSwitch).toBe("इंटरनेट कनेक्शन नहीं है।");
    expect(afterSwitch).not.toBe(beforeSwitch);
  });

  it("defaults to the common namespace — every current caller (toast copy) lives there", () => {
    expect(translate("actions.cancel")).toBe("Cancel");
  });

  it("accepts an explicit namespace for callers outside common", async () => {
    // Fails if the namespace argument were silently ignored (e.g. always resolving against
    // `common`, where "otp.title" does not exist and i18next would fall back to the raw key).
    expect(translate("otp.title", "auth")).toBe("Enter the code");

    await loadLanguage("hi");
    expect(translate("otp.title", "auth")).toBe("कोड दर्ज करें");
  });
});
