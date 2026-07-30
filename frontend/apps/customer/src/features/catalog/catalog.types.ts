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
  description: string;
  estimatedMinutes: number;
  variants: CatalogVariant[];
  /** The lowest variant price, for the "from ₹X" line. 0 when a service has no variants. */
  fromPaise: number;
}

/** A category with the services that belong to it, ready to render as one section. */
export interface CatalogSection {
  category: CatalogCategory;
  services: CatalogService[];
}
