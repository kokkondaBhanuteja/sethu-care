import { PackageOpen } from "lucide-react";
import { useTranslation } from "@sethu/i18n";

/**
 * The store browse screen's empty state — genuinely nothing on sale yet. Unlike
 * ../catalog/CatalogEmpty this screen has no search box to preserve, so it is safe to own via
 * QueryBoundary's `isEmpty`/`empty` rather than needing the body to render it inline.
 */
export function StoreEmpty() {
  const { t } = useTranslation("store");

  return (
    <div className="flex flex-col items-center gap-2 px-6 py-16 text-center">
      <PackageOpen className="size-8 text-muted" aria-hidden="true" />
      <p className="text-base font-semibold text-ink">{t("browse.emptyTitle")}</p>
      <p className="max-w-xs text-sm text-muted">{t("browse.emptySubtitle")}</p>
    </div>
  );
}
