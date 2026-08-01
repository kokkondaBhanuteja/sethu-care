import type { ProductImageResponse, ProductResponse } from "@sethu/api-client";

import type { StoreProduct, StoreProductImage } from "./store.types";

// PURE mappers: wire shapes in, screen shapes out, no I/O. Mirrors ../catalog/catalog.api.map.ts's
// own rule — a record we cannot identify or price is DROPPED, not rendered blank.

export function toProductImage(raw: ProductImageResponse): StoreProductImage | null {
  if (!raw.id || !raw.url) return null;
  return { id: raw.id, url: raw.url, sortOrder: raw.sort_order ?? 0 };
}

export function toProduct(raw: ProductResponse): StoreProduct | null {
  if (!raw.id || !raw.brand || !raw.model || !raw.category_id) return null;
  // list_price_paise is the integer for arithmetic; `list_price` is the pre-decimalised SEND format
  // (money.FromRupees's own input shape) and is deliberately never read here — see @sethu/domain's
  // own warning that paiseToRupeeString/list_price must never reach a screen as display text.
  if (typeof raw.list_price_paise !== "number") return null;

  const images = (raw.images ?? []).map(toProductImage).filter(isPresent);
  images.sort((left, right) => left.sortOrder - right.sortOrder);

  return {
    id: raw.id,
    categoryId: raw.category_id,
    brand: raw.brand,
    model: raw.model,
    warrantyMonths: raw.warranty_months ?? 0,
    listPricePaise: raw.list_price_paise,
    description: raw.description ?? "",
    images,
    inStock: raw.in_stock ?? false,
  };
}

function isPresent<Value>(value: Value | null): value is Value {
  return value !== null;
}
