// The shapes the catalog SCREENS work in — post-mapper, every field required.
//
// They exist because huma runs with FieldsOptionalByDefault, so every field on every generated
// response is optional, including ids and names. Screens must not each decide what to do about a
// service with no name: the mappers narrow once, at the boundary, and drop anything unusable.

export interface CatalogCategory {
  id: string;
  name: string;
  slug: string;
  /** Server-assigned display order. The list is sorted by it, then by name for stable ties. */
  sortOrder: number;
}

export interface CatalogVariant {
  id: string;
  name: string;
  /** Paise, for arithmetic. Never format money by hand — use @sethu/domain. */
  pricePaise: number;
}

export interface CatalogService {
  id: string;
  categoryId: string;
  name: string;
  /**
   * The backend-assigned, human-legible identifier ("ac-repair"). Used to look up this service's
   * photograph in `catalog.images.ts` — a stable slug is a safer join key for that lookup than the
   * opaque `id`, because a content editor can read and reason about it. Empty when the server sent
   * none, in which case the image lookup falls back to the shared default photo.
   */
  slug: string;
  description: string;
  estimatedMinutes: number;
  variants: CatalogVariant[];
  /** The lowest variant price, for the "from ₹X" line. 0 when a service has no variants. */
  fromPaise: number;
  /**
   * What this service covers, already resolved to the reader's language.
   *
   * Empty on the LIST — the server only sends inclusions on the detail read, because the list never
   * renders them and three locales per bullet across a whole catalogue is payload nobody displays.
   */
  inclusions: string[];
}

/** A category with the services that belong to it, ready to render as one section. */
export interface CatalogSection {
  category: CatalogCategory;
  services: CatalogService[];
}
