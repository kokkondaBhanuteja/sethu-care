import { useQuery, type UseQueryResult } from "@tanstack/react-query";

import { fetchProducts } from "./products.api";
import { PRODUCT_QUERY_KEYS } from "./products.constants";
import type { AdminProduct } from "./products.types";

/** The catalogue list read — every product, sellable or draft, for the admin's own management view
 *  (contrast the public `/products` read, which is sellable-only and lives in apps/customer). */
export function useProducts(): UseQueryResult<readonly AdminProduct[]> {
  return useQuery({
    queryKey: PRODUCT_QUERY_KEYS.list,
    queryFn: ({ signal }) => fetchProducts(signal),
  });
}
