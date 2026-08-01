/**
 * Query keys for the store reads.
 *
 * No locale in the key, unlike catalog's service detail — a product carries no per-language field
 * (brand/model/description are all stored once, not resolved per locale), so there is nothing that
 * would go stale on a language switch.
 */
export const STORE_QUERY_KEYS = {
  products: ["store", "products"] as const,
  product: (productId: string) => ["store", "product", productId] as const,
} as const;
