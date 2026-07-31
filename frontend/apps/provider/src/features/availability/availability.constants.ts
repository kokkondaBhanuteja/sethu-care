/**
 * Query keys and the one shared magic number for the availability + online-location feature.
 */
export const AVAILABILITY_QUERY_KEYS = {
  profile: ["provider", "availability", "profile"] as const,
} as const;

/**
 * Dispatch ranks the idle online technician on approximate proximity (see
 * `backend/db/queries/dispatch.sql`'s `ListDispatchCandidates`, ordered by distance first). A
 * write per GPS tick buys no ranking precision worth its battery and database cost, so location
 * writes are throttled to at most one every 60 seconds — see `useOnlineLocation.ts`.
 */
export const LOCATION_WRITE_THROTTLE_MS = 60_000;
