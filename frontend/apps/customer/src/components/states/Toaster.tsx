import { useTranslation } from "@sethu/i18n";
import { Toaster as PromotedToaster } from "@sethu/ui-web";

/**
 * Thin app-local wrapper over @sethu/ui-web's promoted Toaster (Task 17). The queue, the
 * three-toast cap, the auto-dismiss timer and the rendering all live in the package now — this
 * component supplies only what a package that must never import @sethu/i18n cannot: the translated
 * dismiss label, and this app's own bottom offset.
 *
 * Sits above the action bar rather than at the top (5rem, not apps/provider's 1rem), because on a
 * phone the thumb — and the eye — are already at the bottom of the screen when a write fails. That
 * offset is a positioning concern this app owns, not @sethu/ui-web — see `Toaster`'s own comment.
 */
export function Toaster() {
  const { t } = useTranslation("common");
  return <PromotedToaster dismissLabel={t("actions.cancel")} bottomOffsetRem={5} />;
}
