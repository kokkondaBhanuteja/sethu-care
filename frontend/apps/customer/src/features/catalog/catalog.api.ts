import { listCategories, listServices, getService } from "@sethu/api-client";

import { toSections, toService } from "./catalog.api.map";
import type { CatalogSection, CatalogService } from "./catalog.types";

// THE ONLY DATA BOUNDARY for this feature. Screens and hooks call these; nothing else imports the
// generated SDK. There is no mock branch — see apps/customer/CLAUDE.md for why this app deliberately
// has none.

/**
 * The browse screen's whole payload: categories with their services.
 *
 * Both reads are UNAUTHENTICATED — `listCategories` and `listServices` carry no security requirement
 * in the contract, which is what lets someone see whether we offer what they need before being asked
 * to create an account. Requiring a session here would lose them at the door.
 *
 * Fired in parallel: they do not depend on each other, and serialising them would double the wait on
 * the first screen a customer ever sees.
 */
export async function fetchCatalog(): Promise<CatalogSection[]> {
  const [categories, services] = await Promise.all([
    listCategories({ throwOnError: true }),
    listServices({ throwOnError: true }),
  ]);
  // Both responses are WRAPPED — { categories: [...] } and { services: [...] } — and both arrays are
  // nullable in the contract, so each needs its own fallback rather than one on the envelope.
  return toSections(categories.data?.categories ?? [], services.data?.services ?? []);
}

/**
 * One service, with its variants — what the detail screen books from.
 *
 * Returns null for a service that exists but cannot be mapped (no id, no name, no category). The
 * screen renders its not-found state rather than a blank record, because a half-rendered service is
 * one a customer might try to book.
 */
export async function fetchService(
  serviceId: string,
  locale: string,
): Promise<CatalogService | null> {
  const response = await getService({ path: { id: serviceId }, throwOnError: true });
  // The locale is resolved HERE rather than sent to the server: the app's language is the customer's
  // choice, not the device's, and the server would have to be told it on every request to know it.
  return response.data ? toService(response.data, locale) : null;
}
