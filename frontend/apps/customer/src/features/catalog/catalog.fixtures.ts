import type { CatalogSection } from "./catalog.types";

// POST-MAPPER fixtures: already in the screens' own shapes, imported by STORIES ONLY.
//
// Deliberately not wire-shaped. A fixture in the generated response shape would need the mapper to run
// to be useful, which makes a story depend on the transport layer it is supposed to be independent of.
// These describe what the screen renders, nothing else.

export const catalogSections: CatalogSection[] = [
  {
    category: { id: "cat-ac", name: "Appliance Repair", slug: "appliance-repair", sortOrder: 1 },
    services: [
      {
        id: "svc-ac-service",
        categoryId: "cat-ac",
        slug: "ac-repair",
        name: "AC service & deep clean",
        description:
          "Full coil and filter clean, gas pressure check, and drainage flush by a trained technician.",
        estimatedMinutes: 75,
        fromPaise: 59900,
        // Post-mapper, so already resolved to one language — the story reviews what a reader sees.
        inclusions: [
          "Full diagnosis and inspection before any work",
          "Indoor and outdoor unit deep clean",
          "Gas pressure check and drainage flush",
          "30-day service warranty",
        ],
        variants: [
          { id: "var-ac-split", name: "Split AC", pricePaise: 59900 },
          { id: "var-ac-window", name: "Window AC", pricePaise: 49900 },
        ],
      },
      {
        id: "svc-fridge",
        categoryId: "cat-ac",
        slug: "refrigerator",
        name: "Refrigerator repair",
        description: "Diagnosis and on-site repair for cooling failures and water leaks.",
        estimatedMinutes: 60,
        fromPaise: 39900,
        inclusions: [],
        variants: [{ id: "var-fridge-single", name: "Single door", pricePaise: 39900 }],
      },
    ],
  },
  {
    category: {
      id: "cat-plumbing",
      name: "Home Maintenance",
      slug: "home-maintenance",
      sortOrder: 2,
    },
    services: [
      {
        id: "svc-tap",
        categoryId: "cat-plumbing",
        slug: "plumbing",
        name: "Tap & mixer repair",
        description: "Leaking or stiff taps repaired or replaced.",
        estimatedMinutes: 45,
        fromPaise: 24900,
        inclusions: [
          "Leak diagnosis across taps, joints and pipes",
          "Standard washers and sealants included",
          "30-day service warranty",
        ],
        variants: [{ id: "var-tap-standard", name: "Standard", pricePaise: 24900 }],
      },
    ],
  },
];

/** One section, for reviewing the layout without the rhythm a second heading provides. */
export const singleSection: CatalogSection[] = [catalogSections[0]!];

/**
 * A service with no variants and no duration — every optional field absent.
 *
 * This is the case the mappers permit and the card has to survive: `fromPaise` is 0, so the price line
 * must be omitted rather than rendered as "From ₹0", which reads as free.
 */
export const sparseSection: CatalogSection[] = [
  {
    category: { id: "cat-misc", name: "Other help", slug: "other", sortOrder: 3 },
    services: [
      {
        id: "svc-bare",
        categoryId: "cat-misc",
        // Empty, deliberately — this doubles as the "no photo sourced" case: getServiceImageUrl
        // falls back to the shared default rather than the card going blank.
        slug: "",
        name: "Handyman visit",
        description: "",
        estimatedMinutes: 0,
        fromPaise: 0,
        inclusions: [],
        variants: [],
      },
    ],
  },
];

/** A description long enough to prove the two-line clamp keeps card heights even. */
export const longDescriptionSection: CatalogSection[] = [
  {
    category: catalogSections[0]!.category,
    services: [
      {
        ...catalogSections[0]!.services[0]!,
        description:
          "A full deep clean covering the indoor and outdoor coils, both filters, the blower wheel, " +
          "the drainage tray and pipe, plus a gas pressure reading and a written report of anything " +
          "found that will need attention within the next six months, with photographs.",
      },
      catalogSections[0]!.services[1]!,
    ],
  },
];
