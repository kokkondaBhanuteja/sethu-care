// The shapes the STORE screens work in — post-mapper, every field required.
//
// Same reasoning as ../catalog/catalog.types.ts: huma runs with FieldsOptionalByDefault, so every
// field on ProductResponse/ProductImageResponse is optional including ids and prices. The mappers
// narrow once, at the boundary, and drop anything unusable rather than let a screen guess.

export interface StoreProductImage {
  id: string;
  url: string;
  sortOrder: number;
}

export interface StoreProduct {
  id: string;
  categoryId: string;
  brand: string;
  model: string;
  warrantyMonths: number;
  /** Paise, for arithmetic and for @sethu/domain's formatPaise — never format money by hand. */
  listPricePaise: number;
  description: string;
  images: StoreProductImage[];
  /**
   * Derived on the backend from unsold product_units — never a stored counter (see
   * backend/internal/catalog/products.go). This slice (C1) shows it as a plain in-stock/out-of-stock
   * flag; there is no buy button yet, so an exact count would promise a purchase this screen cannot
   * fulfil.
   */
  inStock: boolean;
}
