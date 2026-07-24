import { useState } from "react";
import { useQuery, type UseQueryResult } from "@tanstack/react-query";

import { SEARCH_DEBOUNCE_MS, useDebouncedValue } from "../../hooks/useDebouncedValue";
import { searchCustomers } from "./customers.api";
import { CUSTOMER_QUERY_KEYS, MIN_QUERY_LENGTH } from "./customers.constants";
import type { CustomerSummary } from "./customers.types";
import { pushRecentLookup, readRecentLookups, type RecentLookup } from "./recentLookups";

export interface UseCustomerLookupResult {
  readonly term: string;
  setTerm: (term: string) => void;
  /** True once the debounced term is long enough to run a search — drives idle vs results. */
  readonly isSearching: boolean;
  readonly query: UseQueryResult<readonly CustomerSummary[]>;
  readonly recent: readonly RecentLookup[];
  /** Record a customer as a recent lookup (call when a result is opened). */
  remember: (customer: CustomerSummary) => void;
}

/**
 * The §6.23 search: debounced so a fast typist fires one request, not one per keystroke; the query
 * is disabled until the term clears `MIN_QUERY_LENGTH`, so an empty box shows recent lookups rather
 * than the whole book. Recent lookups persist locally.
 */
export function useCustomerLookup(): UseCustomerLookupResult {
  const [term, setTerm] = useState("");
  const [recent, setRecent] = useState<readonly RecentLookup[]>(() => readRecentLookups());

  const debounced = useDebouncedValue(term, SEARCH_DEBOUNCE_MS).trim();
  const isSearching = debounced.length >= MIN_QUERY_LENGTH;

  const query = useQuery({
    queryKey: CUSTOMER_QUERY_KEYS.search(debounced),
    queryFn: ({ signal }) => searchCustomers(debounced, signal),
    enabled: isSearching,
  });

  const remember = (customer: CustomerSummary) => setRecent(pushRecentLookup(customer));

  return { term, setTerm, isSearching, query, recent, remember };
}
