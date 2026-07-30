/**
 * Query keys for the catalog reads.
 *
 * The catalogue changes on the order of days, so these tolerate a long stale time — the app-wide 60s
 * default already covers it, and nothing here needs polling. Anything genuinely live sets its own.
 */
export const CATALOG_QUERY_KEYS = {
  sections: ["catalog", "sections"] as const,
  service: (serviceId: string) => ["catalog", "service", serviceId] as const,
} as const;
