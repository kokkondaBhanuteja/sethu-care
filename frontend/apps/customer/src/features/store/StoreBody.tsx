import { formatPaise } from "@sethu/domain";
import { useTranslation } from "@sethu/i18n";
import { AspectImage, StatusPill, cn } from "@sethu/ui-web";

import type { StoreProduct } from "./store.types";

export interface StoreBodyProps {
  products: StoreProduct[];
  onSelectProduct: (productId: string) => void;
}

/**
 * The store browse body — PROPS ONLY. No fetching, no stores, no router — same rule
 * ../catalog/CatalogBody follows, for the same reason: every state here is reviewable in Storybook
 * from a fixture, including the ones awkward to reach live (no stock, a product with one photo only).
 *
 * NO BUY BUTTON ON THE GRID CARD, still — deliberately, not a leftover. "Add to cart" lives on the
 * detail screen this hands off to (ProductDetailBody.tsx), one tap deeper: a browse card is for
 * comparing options at a glance, and a buy affordance on every one of a dozen cards would compete
 * with that (docs/superpowers/specs/2026-08-01-appliance-store-design.md).
 *
 * RESPONSIVE: mirrors CatalogBody's `max-w-7xl` + `sm:`/`lg:` grid.
 */
export function StoreBody({ products, onSelectProduct }: StoreBodyProps) {
  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-6 p-4 pb-6 sm:px-6 lg:px-8">
      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {products.map((product) => (
          <li key={product.id}>
            <ProductCard product={product} onSelect={() => onSelectProduct(product.id)} />
          </li>
        ))}
      </ul>
    </div>
  );
}

function ProductCard({ product, onSelect }: { product: StoreProduct; onSelect: () => void }) {
  const { t } = useTranslation("store");
  const cover = product.images[0];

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
        src={cover?.url}
        alt={t("image.productAlt", { brand: product.brand, model: product.model })}
        aspectRatio={4 / 3}
      />

      <div className="flex flex-1 flex-col gap-1 p-4">
        <span className="text-base font-medium text-ink">
          {product.brand} {product.model}
        </span>

        {product.description ? (
          <span className="line-clamp-2 text-sm text-muted">{product.description}</span>
        ) : null}

        <div className="mt-auto flex items-center justify-between gap-3 pt-2 text-sm">
          <span className="font-semibold text-ink">{formatPaise(product.listPricePaise)}</span>
          <StatusPill tone={product.inStock ? "success" : "neutral"} size="sm">
            {product.inStock ? t("card.inStock") : t("card.outOfStock")}
          </StatusPill>
        </div>
      </div>
    </button>
  );
}
