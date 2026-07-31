/**
 * Query keys for the catalog reads.
 *
 * The catalogue changes on the order of days, so these tolerate a long stale time — the app-wide 60s
 * default already covers it, and nothing here needs polling. Anything genuinely live sets its own.
 */
export const CATALOG_QUERY_KEYS = {
  sections: ["catalog", "sections"] as const,
  // Keyed by LANGUAGE too: the detail read resolves inclusions to one language, so a cached English
  // copy must not be served after the customer switches to Hindi or Telugu.
  service: (serviceId: string, locale: string) =>
    ["catalog", "service", serviceId, locale] as const,
} as const;
