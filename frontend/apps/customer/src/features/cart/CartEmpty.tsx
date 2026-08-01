import { ShoppingCart } from "lucide-react";
import { useTranslation } from "@sethu/i18n";
import { Button } from "@sethu/ui-web";

export interface CartEmptyProps {
  onBrowse: () => void;
}

/** The cart's empty state — mirrors ../store/StoreEmpty.tsx's shape, with a way back to the store
 *  since an empty cart's only useful next step is to go find something to add. */
export function CartEmpty({ onBrowse }: CartEmptyProps) {
  const { t } = useTranslation("cart");

  return (
    <div className="flex flex-col items-center gap-3 px-6 py-16 text-center">
      <ShoppingCart className="size-8 text-muted" aria-hidden="true" />
      <p className="text-base font-semibold text-ink">{t("empty.title")}</p>
      <p className="max-w-xs text-sm text-muted">{t("empty.subtitle")}</p>
      <Button variant="outline" onClick={onBrowse} className="mt-2 h-11">
        {t("empty.browse")}
      </Button>
    </div>
  );
}
