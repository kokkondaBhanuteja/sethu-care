import type { CategoryResponse, ServiceResponse, VariantResponse } from "@sethu/api-client";

import type {
  CatalogCategory,
  CatalogSection,
  CatalogService,
  CatalogVariant,
} from "./catalog.types";

// PURE mappers: wire shapes in, screen shapes out, no I/O. Kept separate from catalog.api.ts so the
// narrowing rules can be read — and later tested — without a transport.
//
// Every field on the generated types is optional (huma's FieldsOptionalByDefault), so each mapper has
// to answer "what if this is missing?". The answer is the same everywhere: a record we cannot
// identify or name is DROPPED, not rendered with a blank or a placeholder. A nameless row in a
// service list is a row a customer cannot choose, and it makes the app look broken rather than empty.

export function toCategory(raw: CategoryResponse): CatalogCategory | null {
  if (!raw.id || !raw.name) return null;
  return {
    id: raw.id,
    name: raw.name,
    slug: raw.slug ?? "",
    sortOrder: raw.sort_order ?? 0,
  };
}

export function toVariant(raw: VariantResponse): CatalogVariant | null {
  if (!raw.id || !raw.name) return null;
  // price_paise is the integer for arithmetic; `price` is a pre-formatted display string we
  // deliberately ignore, so all money in the app is formatted one way by @sethu/domain.
  if (typeof raw.price_paise !== "number") return null;
  return { id: raw.id, name: raw.name, pricePaise: raw.price_paise };
}

/**
 * Resolve each bullet to one language.
 *
 * Falls back to English when the reader's locale is missing, so a half-translated service degrades to
 * English rather than to a blank bullet — and drops an entry that has neither, because an empty bullet
 * with a tick beside it reads as a promise with the words missing.
 */
export function resolveInclusions(raw: ServiceResponse["inclusions"], locale: string): string[] {
  return (raw ?? [])
    .map((entry) => entry[locale] ?? entry.en ?? "")
    .filter((text) => text.trim().length > 0);
}

export function toService(raw: ServiceResponse, locale = "en"): CatalogService | null {
  if (!raw.id || !raw.name || !raw.category_id) return null;

  const variants = (raw.variants ?? []).map(toVariant).filter(isPresent);
  return {
    id: raw.id,
    categoryId: raw.category_id,
    name: raw.name,
    slug: raw.slug ?? "",
    description: raw.description ?? "",
    estimatedMinutes: raw.estimated_minutes ?? 0,
    variants,
    fromPaise: variants.length > 0 ? Math.min(...variants.map((entry) => entry.pricePaise)) : 0,
    inclusions: resolveInclusions(raw.inclusions, locale),
  };
}

/**
 * Group services under their categories.
 *
 * CONTRACT GAP, worked with rather than around: `listServices` accepts no category filter, so the app
 * fetches every service and groups locally. That is fine at slice-1 catalogue size and would need a
 * server-side filter (or pagination) before the catalogue grows large — it is one request either way,
 * so the cost today is bytes, not round trips.
 *
 * A category with no services is dropped. An empty section is a heading that promises something and
 * delivers nothing, which reads worse than the category simply not being offered yet.
 */
export function toSections(
  rawCategories: CategoryResponse[],
  rawServices: ServiceResponse[],
): CatalogSection[] {
  // Explicit arrow, not a bare reference: Array.map passes the INDEX as its second argument, which
  // would land in `locale`. The list carries no inclusions anyway — the server sends them only on the
  // detail read — so the default is correct here.
  const services = rawServices.map((raw) => toService(raw)).filter(isPresent);
  const byCategory = new Map<string, CatalogService[]>();
  for (const service of services) {
    const bucket = byCategory.get(service.categoryId);
    if (bucket) bucket.push(service);
    else byCategory.set(service.categoryId, [service]);
  }

  return rawCategories
    .map(toCategory)
    .filter(isPresent)
    .sort((left, right) => left.sortOrder - right.sortOrder || left.name.localeCompare(right.name))
    .map((category) => ({ category, services: byCategory.get(category.id) ?? [] }))
    .filter((section) => section.services.length > 0);
}

function isPresent<Value>(value: Value | null): value is Value {
  return value !== null;
}
