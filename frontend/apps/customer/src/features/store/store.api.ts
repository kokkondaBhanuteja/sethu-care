import { getProduct, listProducts } from "@sethu/api-client";

import { toProduct } from "./store.api.map";
import type { StoreProduct } from "./store.types";

// THE ONLY DATA BOUNDARY for this feature. Screens and hooks call these; nothing else imports the
// generated SDK — same rule ../catalog/catalog.api.ts follows, for the same reason (this app has no
// mock transport, see apps/customer/CLAUDE.md).

/**
 * The store browse read: every SELLABLE appliance. UNAUTHENTICATED, like the service catalogue —
 * `listProducts` carries no security requirement in the contract, so browsing the store needs no
 * account either. Products the backend has not finished setting up (no image yet, or not flipped
 * `is_sellable`) are filtered server-side, not here — this screen never sees a draft to accidentally
 * render.
 */
export async function fetchProducts(): Promise<StoreProduct[]> {
  const response = await listProducts({ throwOnError: true });
  return (response.data?.products ?? []).map(toProduct).filter(isPresent);
}

/**
 * One product's detail — what the detail screen shows. Returns null for a product that exists on
 * the wire but cannot be mapped (no id, brand, model or price); the screen renders its not-found
 * state rather than a half-rendered record.
 *
 * A product id that does not exist, OR one that exists but is not (yet) `is_sellable`, both 404 —
 * `getProduct` maps to backend's `GetSellableProductModel`, which refuses a draft by id exactly like
 * it is absent from the list, on purpose: a customer must not learn a draft's id is real before it
 * is ready to show. Both surface as this query's ERROR state (isError), not as null.
 */
export async function fetchProduct(productId: string): Promise<StoreProduct | null> {
  const response = await getProduct({ path: { id: productId }, throwOnError: true });
  return response.data ? toProduct(response.data) : null;
}

function isPresent<Value>(value: Value | null): value is Value {
  return value !== null;
}
