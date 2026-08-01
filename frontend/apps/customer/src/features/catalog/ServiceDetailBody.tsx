import { Check, Clock, ShieldCheck } from "lucide-react";
import { formatPaise } from "@sethu/domain";
import { useTranslation } from "@sethu/i18n";
import { AspectImage, cn } from "@sethu/ui-web";

import { getServiceImageUrl } from "./catalog.images";
import type { CatalogService, CatalogVariant } from "./catalog.types";

export interface ServiceDetailBodyProps {
  service: CatalogService;
  /** The chosen variant id, or null before a choice has been made. */
  selectedVariantId: string | null;
  onSelectVariant: (variantId: string) => void;
}

// The hero's box, in device pixels — wide enough to read as a photograph rather than a banner strip
// once the reading column caps at max-w-3xl on a desktop viewport.
const HERO_IMAGE_SIZE = { width: 1200, height: 675 };

/**
 * The service detail body — PROPS ONLY, and deliberately without the Book button.
 *
 * The action lives in the screen's ActionBar: the one decision on a screen belongs in fixed chrome
 * where it cannot be scrolled away from.
 *
 * The hero is `loading="eager"` (unlike the catalogue's card thumbnails): it is the only image here
 * and sits above the fold, so lazy-loading it would only delay the photo a customer came to see.
 * `max-w-3xl` centers the reading column on a desktop viewport rather than stretching it edge-to-edge.
 */
export function ServiceDetailBody({
  service,
  selectedVariantId,
  onSelectVariant,
}: ServiceDetailBodyProps) {
  const { t } = useTranslation("catalog");
  const { t: tBooking } = useTranslation("booking");

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-5 pb-4">
      <AspectImage
        src={getServiceImageUrl(service.slug, HERO_IMAGE_SIZE)}
        alt={t("image.serviceAlt", { name: service.name })}
        aspectRatio={16 / 9}
        loading="eager"
        className="sm:rounded-card"
      />

      {/* Padded on mobile, flush on `sm:`+ — the hero above is full-bleed on a phone but the container
          itself already carries the margin once the reading column stops filling the viewport. */}
      <div className="flex flex-col gap-5 px-4 sm:px-0">
        <header className="flex flex-col gap-2">
          <h1 className="text-xl font-semibold text-ink">{service.name}</h1>
          {service.description ? (
            <p className="text-sm leading-relaxed text-muted">{service.description}</p>
          ) : null}
        </header>

        <ul className="flex flex-wrap gap-4 text-sm">
          {service.estimatedMinutes > 0 ? (
            <li className="flex items-center gap-1.5 text-muted">
              <Clock className="size-4" aria-hidden="true" />
              {t("home.minutes", { count: service.estimatedMinutes })}
            </li>
          ) : null}
          {/* Salaried, background-checked technicians: the product's actual differentiator against a
              gig marketplace, stated where the customer decides. */}
          <li className="flex items-center gap-1.5 text-muted">
            <ShieldCheck className="size-4" aria-hidden="true" />
            {t("home.verifiedPros")}
          </li>
        </ul>

        {/* Per-service inclusions, already resolved to the reader's language. NO section renders when
            empty rather than a generic promise — the same boilerplate under every service is how a
            guarantee stops meaning anything. */}
        {service.inclusions.length > 0 ? (
          <section className="flex flex-col gap-2 rounded-card border border-border bg-surface p-4">
            <h2 className="text-base font-semibold text-ink">{tBooking("detail.included")}</h2>
            <ul className="flex flex-col gap-1.5">
              {service.inclusions.map((inclusion) => (
                <li key={inclusion} className="flex items-start gap-2 text-sm text-muted">
                  <Check className="mt-0.5 size-4 shrink-0 text-accent-green" aria-hidden="true" />
                  {inclusion}
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {service.variants.length > 0 ? (
          <section className="flex flex-col gap-2">
            <h2 className="text-base font-semibold text-ink">{t("detail.chooseOption")}</h2>
            <ul className="flex flex-col gap-2" role="radiogroup" aria-label={service.name}>
              {service.variants.map((variant) => (
                <li key={variant.id}>
                  <VariantRow
                    variant={variant}
                    isSelected={variant.id === selectedVariantId}
                    onSelect={() => onSelectVariant(variant.id)}
                  />
                </li>
              ))}
            </ul>
          </section>
        ) : (
          // A service with no variants cannot be priced or booked. Say so rather than showing an empty
          // section above a button that would fail.
          <p className="rounded-card border border-border bg-surface p-4 text-sm text-muted">
            {t("detail.unavailable")}
          </p>
        )}
      </div>
    </div>
  );
}

function VariantRow({
  variant,
  isSelected,
  onSelect,
}: {
  variant: CatalogVariant;
  isSelected: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={isSelected}
      onClick={onSelect}
      className={cn(
        "flex min-h-14 w-full items-center justify-between gap-3 rounded-card border px-4 text-left",
        "focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
        // Selection is carried by border AND weight, never colour alone — a token requirement, and
        // the reason this reads correctly for a colour-blind customer in daylight.
        isSelected
          ? "border-primary bg-inset font-semibold text-ink"
          : "border-border bg-surface text-ink hover:bg-inset",
      )}
    >
      <span className="min-w-0 flex-1 truncate">{variant.name}</span>
      <span className={cn("shrink-0", isSelected ? "font-semibold" : "font-medium")}>
        {formatPaise(variant.pricePaise)}
      </span>
    </button>
  );
}
