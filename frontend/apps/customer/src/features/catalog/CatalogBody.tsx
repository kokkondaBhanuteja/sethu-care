import { Clock } from "lucide-react";
import { formatPaise } from "@sethu/domain";
import { useTranslation } from "@sethu/i18n";
import { AspectImage, SearchInput, cn } from "@sethu/ui-web";

import { CatalogEmpty } from "./CatalogEmpty";
import { getServiceImageUrl } from "./catalog.images";
import type { CatalogSection, CatalogService } from "./catalog.types";

export interface CatalogBodyProps {
  sections: CatalogSection[];
  query: string;
  onQueryChange: (next: string) => void;
  onSelectService: (serviceId: string) => void;
}

// The card thumbnail's box, in device pixels — 4:3 reads as a photograph rather than a banner strip
// at card width, and stays legible in a 3-up desktop grid.
const CARD_IMAGE_SIZE = { width: 480, height: 360 };

/**
 * The browse screen body — PROPS ONLY. No fetching, no stores, no router.
 *
 * That is what makes every state in this feature reviewable in Storybook from a fixture, including the
 * ones that are awkward to reach against a live backend (a single category, a service with no price, a
 * search that matches nothing).
 *
 * RESPONSIVE: a `max-w-7xl` centered container plus a `sm:`/`lg:` grid, so a customer on a desktop
 * browser gets a multi-column catalogue rather than a single mobile-width column stranded in the
 * middle of the screen — the layout below `sm` is unchanged.
 */
export function CatalogBody({ sections, query, onQueryChange, onSelectService }: CatalogBodyProps) {
  const { t } = useTranslation("catalog");

  if (sections.length === 0) {
    return (
      <div className="mx-auto flex w-full max-w-7xl flex-col">
        <div className="p-4 sm:px-6 lg:px-8">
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
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-6 pb-6">
      <div className="p-4 pb-0 sm:px-6 lg:px-8">
        <SearchInput
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
          onClear={() => onQueryChange("")}
          clearLabel={t("search.clear")}
          placeholder={t("search.placeholder")}
        />
      </div>

      {sections.map((section) => (
        <section key={section.category.id} className="flex flex-col gap-3 px-4 sm:px-6 lg:px-8">
          <h2 className="text-base font-semibold text-ink">{section.category.name}</h2>
          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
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
        "flex h-full w-full flex-col overflow-hidden rounded-card border border-border bg-surface text-left",
        "focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none hover:bg-inset",
      )}
    >
      <AspectImage
        src={getServiceImageUrl(service.slug, CARD_IMAGE_SIZE)}
        alt={t("image.serviceAlt", { name: service.name })}
        aspectRatio={4 / 3}
      />

      <div className="flex flex-1 flex-col gap-1 p-4">
        <span className="text-base font-medium text-ink">{service.name}</span>

        {service.description ? (
          // Two lines, then clamp. A long description must not make cards different heights down the
          // list, which turns a scannable list into a ragged one.
          <span className="line-clamp-2 text-sm text-muted">{service.description}</span>
        ) : null}

        <span className="mt-auto flex items-center gap-3 pt-2 text-sm">
          {/* fromPaise is 0 when a service has no variants — show nothing rather than "From ₹0",
              which reads as free. */}
          {service.fromPaise > 0 ? (
            <span className="font-semibold text-ink">
              {t("home.startingAt", { price: formatPaise(service.fromPaise) })}
            </span>
          ) : null}
          {service.estimatedMinutes > 0 ? (
            <span className="flex items-center gap-1 text-muted">
              <Clock className="size-3.5" aria-hidden="true" />
              {t("home.minutes", { count: service.estimatedMinutes })}
            </span>
          ) : null}
        </span>
      </div>
    </button>
  );
}
