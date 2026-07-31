/**
 * Query keys for the today read.
 *
 * A technician's day changes on the order of minutes (a new dispatch, a completed job), so this
 * does not set a long stale time the way the customer catalogue does — the app-wide default query
 * client behaviour covers it, and the screen's own refetch (pull-to-refresh, focus regain) is what
 * keeps it current.
 */
export const TODAY_QUERY_KEYS = {
  jobs: ["provider", "today", "jobs"] as const,
} as const;
