import { useQuery } from "@tanstack/react-query";

import { fetchProducts } from "./store.api";
import { STORE_QUERY_KEYS } from "./store.constants";
import type { StoreProduct } from "./store.types";

export interface StoreState {
  products: StoreProduct[];
  isLoading: boolean;
  isError: boolean;
  error: unknown;
  refetch: () => void;
}

/**
 * The browse screen's data. No local search/filter yet (unlike useCatalog) — a store slice this
 * small (C1: catalogue + browse + detail, no cart) does not need it; add one the same way
 * useCatalog does if the store grows past a single-screen grid.
 */
export function useStore(): StoreState {
  const products = useQuery({
    queryKey: STORE_QUERY_KEYS.products,
    queryFn: fetchProducts,
  });

  return {
    products: products.data ?? [],
    isLoading: products.isPending,
    isError: products.isError,
    error: products.error,
    refetch: () => void products.refetch(),
  };
}
