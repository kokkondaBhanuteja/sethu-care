import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";

import { fetchCatalog } from "./catalog.api";
import { CATALOG_QUERY_KEYS } from "./catalog.constants";
import type { CatalogSection } from "./catalog.types";

/** Below this, a search term is more likely a typo than an intent. */
const MIN_QUERY_LENGTH = 2;

export interface CatalogState {
  sections: CatalogSection[];
  query: string;
  setQuery: (next: string) => void;
  isLoading: boolean;
  isError: boolean;
  error: unknown;
  refetch: () => void;
}

/**
 * The browse screen's data and its search.
 *
 * SEARCH IS LOCAL, and that is a deliberate consequence of the contract: `listServices` accepts no
 * query parameter, and the whole catalogue arrives in one request anyway. Filtering in memory is
 * therefore instant and needs no debounce — there is no request to debounce. If the catalogue ever
 * outgrows a single response this has to become a server-side search, and the comment in
 * catalog.api.map.ts marks the same seam.
 */
export function useCatalog(): CatalogState {
  const [query, setQuery] = useState("");

  const catalog = useQuery({
    queryKey: CATALOG_QUERY_KEYS.sections,
    queryFn: fetchCatalog,
  });

  const sections = useMemo(() => filterSections(catalog.data ?? [], query), [catalog.data, query]);

  return {
    sections,
    query,
    setQuery,
    isLoading: catalog.isPending,
    isError: catalog.isError,
    error: catalog.error,
    // NO `isEmpty` HERE ON PURPOSE. Emptiness belongs to CatalogBody, which keeps the search input on
    // screen while showing it — a boundary-level empty state replaces the whole body and takes the
    // search box with it, leaving a customer unable to clear the term that produced no results.
    // Exposing the flag here would invite exactly that wiring.
    refetch: () => void catalog.refetch(),
  };
}

/**
 * Filter services by name or description, dropping sections left with nothing.
 *
 * Matches the DESCRIPTION as well as the name, because a customer searching "leak" is describing a
 * problem, not naming a service — "Tap & mixer repair" does not contain the word they typed.
 */
function filterSections(sections: CatalogSection[], query: string): CatalogSection[] {
  const term = query.trim().toLowerCase();
  if (term.length < MIN_QUERY_LENGTH) return sections;

  return sections
    .map((section) => ({
      category: section.category,
      services: section.services.filter(
        (service) =>
          service.name.toLowerCase().includes(term) ||
          service.description.toLowerCase().includes(term),
      ),
    }))
    .filter((section) => section.services.length > 0);
}
