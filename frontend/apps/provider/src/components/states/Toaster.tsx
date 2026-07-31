import { useTranslation } from "@sethu/i18n";
import { Toaster as PromotedToaster } from "@sethu/ui-web";

/**
 * Thin app-local wrapper over @sethu/ui-web's promoted Toaster (Task 17). The queue, the
 * three-toast cap, the auto-dismiss timer and the rendering all live in the package now — this
 * component supplies only what a package that must never import @sethu/i18n cannot: the translated
 * dismiss label, and this app's own bottom offset.
 *
 * Mounted in `App.tsx`, OUTSIDE `<Routes>`, so a toast survives the navigation a failed write can
 * itself trigger (e.g. the availability switch's `MutationCache` toast staying visible while
 * `resolveAvailabilityAction` routes to `notificationsRequired`).
 *
 * `bottomOffsetRem={1}`, not apps/customer's `5` — this app has no bottom action bar to clear, so
 * the toast sits closer to the safe-area edge. That offset is a positioning concern this app owns,
 * not @sethu/ui-web — see `Toaster`'s own comment.
 */
export function Toaster() {
  const { t } = useTranslation("common");
  return <PromotedToaster dismissLabel={t("actions.cancel")} bottomOffsetRem={1} />;
}
