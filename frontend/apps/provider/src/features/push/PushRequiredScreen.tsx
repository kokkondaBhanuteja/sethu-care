import { currentPlatform } from "@sethu/core";
import { useTranslation } from "@sethu/i18n";
import { AppBar, MobileShell } from "@sethu/ui-web";

import { PushRequiredBody } from "./PushRequiredBody";
import { openAppSettings } from "./push.settings";
import { usePushPermission } from "./usePushPermission";

/**
 * The screen `RequirePushPermission` routes every signed-in technician to until push is granted.
 * Data-owning: reads `usePushPermission()` and hands its status/actions down to the props-only Body.
 *
 * No back affordance: there is nowhere to go back TO that would not immediately redirect here
 * again, and no bottom chrome for the same reason `pages/TodayPage.tsx` omits it — this app has no
 * tabs.
 *
 * `isWeb` is threaded down so `PushRequiredBody` can swap the denied state's "Open Settings" button
 * for instructional text on web. `push.settings.ts`'s `openAppSettings` is a documented no-op there
 * (no cross-browser deep link to a site's permission panel exists), and since web now BLOCKS on push
 * permission the same as native, this is the one screen every web technician who has denied
 * notifications is stuck on — a button that visibly does nothing is worse than no button at all.
 */
export function PushRequiredScreen() {
  const { t } = useTranslation("provider");
  const { status, request } = usePushPermission();
  const isWeb = currentPlatform() === "web";

  return (
    <MobileShell appBar={<AppBar title={t("pushRequired.title")} />}>
      <PushRequiredBody
        status={status}
        isWeb={isWeb}
        onEnable={() => void request()}
        onOpenSettings={() => void openAppSettings()}
        title={t("pushRequired.title")}
        explainer={t("pushRequired.explainer")}
        deniedTitle={t("pushRequired.deniedTitle")}
        deniedExplainer={t("pushRequired.deniedExplainer")}
        deniedExplainerWeb={t("pushRequired.deniedExplainerWeb")}
        enableLabel={t("pushRequired.enable")}
        openSettingsLabel={t("pushRequired.openSettings")}
      />
    </MobileShell>
  );
}
