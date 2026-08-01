import { useState } from "react";
import { useTranslation } from "@sethu/i18n";

import { PushOptInBanner } from "./PushOptInBanner";
import { usePushPermission } from "./usePushPermission";

/**
 * The data-owning half of the opt-in nudge: reads `usePushPermission()` and decides whether the
 * soft banner belongs on screen at all.
 *
 * WHY THE LIVE-BOOKING SCREEN, NOT FIRST LAUNCH. Asking before a customer has any reason to say yes
 * is the prompt people decline on reflex — and on iOS, a declined prompt cannot be shown again
 * in-app. The live-booking screen is the first moment a customer is actually staring at something
 * that updates ("is my technician close yet?"), which is exactly when "we can tell you without you
 * watching this screen" is a benefit they can feel, not an abstract permission ask.
 *
 * Renders nothing for every status except "prompt" (never asked yet, on native): "unavailable"
 * (web — push cannot be delivered there at all, so there is nothing honest to offer), "loading"
 * (the native check has not resolved; showing the banner and then yanking it a moment later reads
 * as broken), "granted" (nothing left to ask), "denied" (accepted gracefully, forever — no
 * re-nagging, and there is no in-app action left to offer either: see `usePushPermission`'s comment
 * on why `request()` itself no-ops once denied).
 *
 * "Not now" is a LOCAL dismissal only (component state, not persisted): it hides the banner for the
 * rest of this screen visit without touching the OS permission at all. A customer who dismisses it
 * on one booking may see it again on their next one — deliberately: this is a soft nudge, not a
 * decision the app should try to remember forever the way it must for a genuine "denied".
 */
export function PushOptInPrompt() {
  const { t } = useTranslation("live");
  const { status, request } = usePushPermission();
  const [dismissed, setDismissed] = useState(false);

  if (status !== "prompt" || dismissed) return null;

  return (
    <PushOptInBanner
      title={t("pushOptIn.title")}
      body={t("pushOptIn.body")}
      enableLabel={t("pushOptIn.enable")}
      dismissLabel={t("pushOptIn.dismiss")}
      onEnable={() => void request()}
      onDismiss={() => setDismissed(true)}
    />
  );
}
