import type { StoreProduct } from "./store.types";

// POST-MAPPER fixtures: already in StoreProduct's own shape, imported by STORIES ONLY — same rule
// ../catalog/catalog.fixtures.ts follows, for the same reason (a wire-shaped fixture would make a
// story depend on the mapper it should be independent of).
//
// Unlike catalog's photography, a product's images arrive as a fully-resolved `url` straight from
// the backend (media.Cloudinary.CloudName() + the stored public_id) — there is no client-side
// slug→url lookup to maintain here. These two Unsplash urls are already used (and confirmed to
// resolve) by ../catalog/catalog.images.ts; reused here only as stand-ins for a Cloudinary photo a
// Storybook fixture has no business depending on.
const WASHING_MACHINE_URL = "https://images.unsplash.com/photo-1626806787461-102c1bfaaea1";
const REFRIGERATOR_URL = "https://images.unsplash.com/photo-1722649939430-9f615b049e7c";

export const sellableProducts: StoreProduct[] = [
  {
    id: "prod-washer",
    categoryId: "cat-appliances",
    brand: "Whirlpool",
    model: "FreshCare 7kg",
    warrantyMonths: 24,
    listPricePaise: 2599900,
    description:
      "Front-load washing machine with steam wash and a 24-month manufacturer warranty, delivered and installed by our own technicians.",
    images: [
      { id: "img-washer-1", url: WASHING_MACHINE_URL, sortOrder: 0 },
      { id: "img-washer-2", url: REFRIGERATOR_URL, sortOrder: 1 },
    ],
    inStock: true,
  },
  {
    id: "prod-fridge",
    categoryId: "cat-appliances",
    brand: "LG",
    model: "InverterCool 260L",
    warrantyMonths: 12,
    listPricePaise: 3199900,
    description: "Double-door frost-free refrigerator with a 12-month warranty.",
    images: [{ id: "img-fridge-1", url: REFRIGERATOR_URL, sortOrder: 0 }],
    inStock: false,
  },
];

/** One product, for reviewing the layout without a second card competing for attention. */
export const singleProduct: StoreProduct[] = [sellableProducts[0]!];

/**
 * A product with no photo yet — the mappers permit this shape (a draft mid-upload could never
 * reach a customer, since it also cannot be `is_sellable`, but the card still has to survive an
 * empty `images` array without going blank). `AspectImage` falls back to its tinted placeholder.
 */
export const noImageProduct: StoreProduct = {
  ...sellableProducts[1]!,
  id: "prod-no-image",
  images: [],
};

/** A description long enough to prove the two-line clamp keeps card heights even. */
export const longDescriptionProduct: StoreProduct = {
  ...sellableProducts[0]!,
  description:
    "A full-size front-load washing machine with steam wash, a 1400 RPM spin cycle, an in-built " +
    "heater, six wash programmes tuned for Indian fabrics and water hardness, and a 24-month " +
    "manufacturer warranty backed by our own technicians for every repair.",
};
