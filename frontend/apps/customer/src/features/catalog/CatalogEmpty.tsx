import { PackageOpen, SearchX } from "lucide-react";
import { useTranslation } from "@sethu/i18n";

export interface CatalogEmptyProps {
  /** The search term that matched nothing, or null when the catalogue itself is empty. */
  query: string | null;
}

/**
 * The browse screen's empty state — a standalone component for the same reason the skeleton is one.
 *
 * TWO DIFFERENT EMPTIES, and telling them apart matters. "No services match your search" means try
 * another word; "nothing here yet" means the catalogue is genuinely bare and there is nothing the
 * customer can do. Collapsing them into one message sends someone looking for a spelling mistake that
 * does not exist.
 */
export function CatalogEmpty({ query }: CatalogEmptyProps) {
  const { t } = useTranslation("catalog");
  const { t: tCommon } = useTranslation("common");
  const isFiltered = query !== null && query.length > 0;
  const Icon = isFiltered ? SearchX : PackageOpen;

  return (
    <div className="flex flex-col items-center gap-2 px-6 py-16 text-center">
      <Icon className="size-8 text-muted" aria-hidden="true" />
      <p className="text-base font-semibold text-ink">
        {isFiltered ? t("search.noResults", { query }) : tCommon("empty.title")}
      </p>
    </div>
  );
}
