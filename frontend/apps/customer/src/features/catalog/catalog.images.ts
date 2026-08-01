// Service photography — the visual-design brief's central thesis is that the CHROME stays
// near-monochrome and the PHOTOGRAPHY carries the app's colour, so this file is what supplies it.
//
// ARCHITECTURE DECISION, recorded rather than hidden: this is a CLIENT-SIDE slug→URL lookup, not a
// backend column. `services` is a backend-owned table (backend/db/seed.sql) — the durable home for
// a photo is an `image_url` column there, read by `toService` alongside every other field, so the
// catalogue and its pictures are managed in one place. That migration was out of scope for this pass;
// choosing the map instead was a deliberate trade for speed, and it is a SEAM: today, shipping a new
// service means a code change here too, which a database-only catalogue update should not require.
// Follow-up: `backend/db/migrations` gets an `image_url` column on `services`, `ServiceResponse` gains
// the field (already generated, never hand-edited), and `toService` reads `raw.image_url` instead of
// calling `getServiceImageUrl` — at which point this file and its slug map are deleted, not extended.
//
// Keyed by SERVICE SLUG (`ServiceResponse.slug`, already on the wire — see catalog.api.map.ts), not
// `id`: a slug is a stable, human-legible identifier a content editor can match against
// `backend/db/seed.sql`'s own service list, where an opaque id cannot be reasoned about by eye.
//
// Every URL is a STABLE Unsplash CDN photo (`images.unsplash.com/photo-<id>`), never the deprecated
// `source.unsplash.com/*` random-redirect endpoint — that endpoint returns a different photo on every
// load, which breaks a fixed aspect ratio and cannot be cached sensibly. Each entry below was fetched
// and confirmed to resolve (HTTP 200, `image/jpeg` or `image/png`) at the time this file was written.
//
// All 16 of `backend/db/seed.sql`'s currently-active services have a distinct entry here — there is
// no active service riding on the default fallback below. `air-cooler` was the one holdout in the
// previous pass and is now retired from the seed's active catalogue rather than photographed (see the
// fallback's own comment, and `backend/db/seed.sql`'s comment above `UPDATE services SET is_active =
// FALSE WHERE slug = 'air-cooler'`), precisely because no honest free photo was ever found for it.
const SERVICE_IMAGE_BASE_URLS: Readonly<Record<string, string>> = {
  "ac-repair": "https://images.unsplash.com/photo-1718203862467-c33159fdc504",
  electrical: "https://images.unsplash.com/photo-1758101755915-462eddc23f57",
  plumbing: "https://images.unsplash.com/photo-1503788943072-cd614c3056cf",
  "ceiling-fan": "https://images.unsplash.com/photo-1611187400381-967bbaa39c49",
  chimney: "https://images.unsplash.com/photo-1451187863213-d1bcbaae3fa3",
  "gas-stove": "https://images.unsplash.com/photo-1608454781855-613047b52c94",
  geyser: "https://images.unsplash.com/photo-1623986854909-279d5d194123",
  handyman: "https://images.unsplash.com/photo-1581621293775-7aac902d7032",
  inverter: "https://images.unsplash.com/photo-1676337167752-2062c6ca7366",
  microwave: "https://images.unsplash.com/photo-1630699144310-980c8ed310e3",
  refrigerator: "https://images.unsplash.com/photo-1722649939430-9f615b049e7c",
  "tv-install": "https://images.unsplash.com/photo-1737737219608-3f3cb84a2269",
  "washing-machine": "https://images.unsplash.com/photo-1626806787461-102c1bfaaea1",
  "water-purifier": "https://images.unsplash.com/photo-1676210133055-eab6ef033ce3",
  // Installation category (new). Repair photos in this file show a technician mid-task; these two
  // show the INSTALLED result in a real room instead — free, non-Unsplash+ "hands mid-repair" shots
  // of an install in progress could not be found (see ac-installation's search terms below), and an
  // appliance sitting correctly in a real kitchen/wall is still real work, not a white-background
  // product shot.
  "ac-installation": "https://images.unsplash.com/photo-1722010811002-a772b2066890",
  "appliance-installation": "https://images.unsplash.com/photo-1622473590925-e3616c0a41bf",
} as const;

/**
 * The fallback for any slug with no entry above — a close-up of hand tools, which reads honestly as
 * "a technician is coming" for a service this map has not been taught yet, rather than a blank card.
 *
 * No currently-active seeded service relies on this today (see the comment above the map). It stays
 * for two reasons: a slug this map has never heard of still needs somewhere to land, and it is the
 * literal photo for `air-cooler` — deactivated in `backend/db/seed.sql` rather than deleted (bookings
 * may hold an FK to it), so a stale row could still resolve here if ever queried directly. Searched
 * repeatedly for a free (non-`Unsplash+`), hands-on "servicing an evaporative/desert cooler" photo for
 * it before giving up — "air-cooler", "swamp cooler", "evaporative cooler", "cooling fan repair",
 * "HVAC technician", "repair service" all either returned product shots on a white background
 * (explicitly the wrong treatment for this pass) or genuine hands-on shots gated behind
 * `plus.unsplash.com` (Unsplash's paid tier, deliberately avoided to keep licensing unambiguous). The
 * same search exhaustion applies to "AC installation, hands mid-fit" and "RO/water purifier
 * installation, hands mid-fit" for the two new Installation-category services above — both turned up
 * only Unsplash+ results, which is why those two use an installed-in-place photo instead of an
 * in-progress one.
 */
const DEFAULT_SERVICE_IMAGE_BASE_URL =
  "https://images.unsplash.com/photo-1581621293775-7aac902d7032";

export interface ServiceImageSize {
  width: number;
  height: number;
}

/**
 * Appends Unsplash's dynamic-imaging query params for the requested box. Kept separate from the
 * stored base URLs so a card thumbnail and a detail hero can each ask for the resolution they need,
 * rather than baking one size into every stored URL.
 */
export function buildServiceImageUrl(baseUrl: string, size: ServiceImageSize): string {
  const params = new URLSearchParams({
    w: String(size.width),
    h: String(size.height),
    q: "80",
    auto: "format",
    fit: "crop",
  });
  return `${baseUrl}?${params.toString()}`;
}

/** The service's photo, sized for the requested box. Never returns nothing — an unmapped or empty slug gets the default. */
export function getServiceImageUrl(slug: string, size: ServiceImageSize): string {
  const baseUrl = SERVICE_IMAGE_BASE_URLS[slug] ?? DEFAULT_SERVICE_IMAGE_BASE_URL;
  return buildServiceImageUrl(baseUrl, size);
}
