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
 */
export function PushRequiredScreen() {
  const { t } = useTranslation("provider");
  const { status, request } = usePushPermission();

  return (
    <MobileShell appBar={<AppBar title={t("pushRequired.title")} />}>
      <PushRequiredBody
        status={status}
        onEnable={() => void request()}
        onOpenSettings={() => void openAppSettings()}
        title={t("pushRequired.title")}
        explainer={t("pushRequired.explainer")}
        deniedTitle={t("pushRequired.deniedTitle")}
        deniedExplainer={t("pushRequired.deniedExplainer")}
        enableLabel={t("pushRequired.enable")}
        openSettingsLabel={t("pushRequired.openSettings")}
      />
    </MobileShell>
  );
}
