import { Clock } from "lucide-react";
import { paiseToRupeeString } from "@sethu/domain";
import { useTranslation } from "@sethu/i18n";
import { SearchInput, cn } from "@sethu/ui-web";

import { CatalogEmpty } from "./CatalogEmpty";
import type { CatalogSection, CatalogService } from "./catalog.types";

export interface CatalogBodyProps {
  sections: CatalogSection[];
  query: string;
  onQueryChange: (next: string) => void;
  onSelectService: (serviceId: string) => void;
}

/**
 * The browse screen body — PROPS ONLY. No fetching, no stores, no router.
 *
 * That is what makes every state in this feature reviewable in Storybook from a fixture, including the
 * ones that are awkward to reach against a live backend (a single category, a service with no price, a
 * search that matches nothing).
 */
export function CatalogBody({ sections, query, onQueryChange, onSelectService }: CatalogBodyProps) {
  const { t } = useTranslation("catalog");

  if (sections.length === 0) {
    return (
      <div className="flex flex-col">
        <div className="p-4">
          <SearchInput
            value={query}
            onChange={(event) => onQueryChange(event.target.value)}
            onClear={() => onQueryChange("")}
            clearLabel={t("search.clear")}
            placeholder={t("search.placeholder")}
          />
        </div>
        <CatalogEmpty query={query} />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6 pb-6">
      <div className="p-4 pb-0">
        <SearchInput
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
          onClear={() => onQueryChange("")}
          clearLabel={t("search.clear")}
          placeholder={t("search.placeholder")}
        />
      </div>

      {sections.map((section) => (
        <section key={section.category.id} className="flex flex-col gap-3 px-4">
          <h2 className="text-base font-semibold text-ink">{section.category.name}</h2>
          <ul className="flex flex-col gap-3">
            {section.services.map((service) => (
              <li key={service.id}>
                <ServiceCard service={service} onSelect={() => onSelectService(service.id)} />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function ServiceCard({ service, onSelect }: { service: CatalogService; onSelect: () => void }) {
  const { t } = useTranslation("catalog");

  return (
    <button
      type="button"
      onClick={onSelect}
      className={cn(
        "flex w-full flex-col gap-1 rounded-card border border-border bg-surface p-4 text-left",
        "focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none hover:bg-inset",
      )}
    >
      <span className="text-base font-medium text-ink">{service.name}</span>

      {service.description ? (
        // Two lines, then clamp. A long description must not make cards different heights down the
        // list, which turns a scannable list into a ragged one.
        <span className="line-clamp-2 text-sm text-muted">{service.description}</span>
      ) : null}

      <span className="flex items-center gap-3 pt-1 text-sm">
        {/* fromPaise is 0 when a service has no variants — show nothing rather than "From ₹0",
            which reads as free. */}
        {service.fromPaise > 0 ? (
          <span className="font-semibold text-ink">
            {t("home.startingAt", { price: paiseToRupeeString(service.fromPaise) })}
          </span>
        ) : null}
        {service.estimatedMinutes > 0 ? (
          <span className="flex items-center gap-1 text-muted">
            <Clock className="size-3.5" aria-hidden="true" />
            {t("home.minutes", { count: service.estimatedMinutes })}
          </span>
        ) : null}
      </span>
    </button>
  );
}
