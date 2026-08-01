import { useState } from "react";
import { ShieldCheck } from "lucide-react";
import { formatPaise } from "@sethu/domain";
import { useTranslation } from "@sethu/i18n";
import { AspectImage, Button, StatusPill, cn } from "@sethu/ui-web";

import type { StoreProduct } from "./store.types";

export interface ProductDetailBodyProps {
  product: StoreProduct;
  /** Adds one unit of this product to the cart. Disabled (and never rendered as a live control)
   *  when `!product.inStock` — see the button below. Slice C2 (cart, checkout, payment — see
   *  docs/superpowers/specs/2026-08-01-appliance-store-design.md): C1 shipped this screen with no
   *  buy button at all, deliberately, because cart and checkout did not exist yet. */
  onAddToCart: () => void;
}

/**
 * The product detail body — PROPS ONLY.
 *
 * An appliance needs several angles (a customer who cannot see the back of a washing machine does
 * not buy it), so the hero switches between every photo via a thumbnail strip rather than showing
 * only the first — `AspectImage` reserves the box for both so neither jumps while loading.
 */
export function ProductDetailBody({ product, onAddToCart }: ProductDetailBodyProps) {
  const { t } = useTranslation("store");
  const [selectedImageId, setSelectedImageId] = useState<string | null>(null);
  const alt = t("image.productAlt", { brand: product.brand, model: product.model });
  const hero = product.images.find((image) => image.id === selectedImageId) ?? product.images[0];

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-5 pb-4">
      <AspectImage
        src={hero?.url}
        alt={alt}
        aspectRatio={16 / 9}
        loading="eager"
        className="sm:rounded-card"
      />

      {product.images.length > 1 ? (
        <ul className="flex gap-2 overflow-x-auto px-4 sm:px-0">
          {product.images.map((image) => (
            <li key={image.id} className="shrink-0">
              <button
                type="button"
                onClick={() => setSelectedImageId(image.id)}
                aria-label={alt}
                aria-current={image.id === (hero?.id ?? product.images[0]?.id)}
                className={cn(
                  "size-16 overflow-hidden rounded-md border-2",
                  "focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                  image.id === (hero?.id ?? product.images[0]?.id)
                    ? "border-primary"
                    : "border-transparent",
                )}
              >
                <AspectImage src={image.url} alt={alt} aspectRatio={1} />
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      <div className="flex flex-col gap-5 px-4 sm:px-0">
        <header className="flex flex-col gap-2">
          <h1 className="text-xl font-semibold text-ink">
            {product.brand} {product.model}
          </h1>
          {product.description ? (
            <p className="text-sm leading-relaxed text-muted">{product.description}</p>
          ) : null}
        </header>

        <div className="flex items-center justify-between gap-3 rounded-card border border-border bg-surface p-4">
          <span className="text-lg font-semibold text-ink">
            {formatPaise(product.listPricePaise)}
          </span>
          <StatusPill tone={product.inStock ? "success" : "neutral"}>
            {product.inStock ? t("card.inStock") : t("card.outOfStock")}
          </StatusPill>
        </div>

        {product.warrantyMonths > 0 ? (
          <p className="flex items-center gap-1.5 text-sm text-muted">
            <ShieldCheck className="size-4" aria-hidden="true" />
            {t("detail.warranty", { count: product.warrantyMonths })}
          </p>
        ) : null}

        <Button className="h-12 w-full" disabled={!product.inStock} onClick={onAddToCart}>
          {product.inStock ? t("detail.addToCart") : t("card.outOfStock")}
        </Button>
      </div>
    </div>
  );
}
