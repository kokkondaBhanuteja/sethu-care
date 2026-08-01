// The appliance store catalogue (slice C1 — see
// docs/superpowers/specs/2026-08-01-appliance-store-design.md). Post-mapper shapes: every field
// required, huma's FieldsOptionalByDefault notwithstanding — the mappers narrow once, at the
// boundary (products.api.map.ts), and a record too broken to render is dropped there rather than
// carried into a screen.

export interface ProductImage {
  readonly id: string;
  readonly url: string;
  readonly sortOrder: number;
}

export interface AdminProduct {
  readonly id: string;
  readonly categoryId: string;
  readonly brand: string;
  readonly model: string;
  readonly warrantyMonths: number;
  /** Paise, for arithmetic and `lib/format`'s money helpers — never format money by hand. */
  readonly listPricePaise: number;
  readonly description: string;
  /** False for a draft still being set up — never yet shown to a customer. */
  readonly isSellable: boolean;
  readonly images: readonly ProductImage[];
  /** Unsold units — derived server-side by counting rows, never a stored counter. */
  readonly availableUnits: number;
  /** Every unit ever received for this model, sold or not. */
  readonly totalUnits: number;
}

export interface ProductFormValues {
  readonly categoryId: string;
  readonly brand: string;
  readonly model: string;
  readonly warrantyMonths: number;
  /** Rupees, as the operator types it — sent to `money.FromRupees` verbatim. */
  readonly listPrice: string;
  readonly description: string;
}

export interface UpdateProductInput extends ProductFormValues {
  readonly isSellable: boolean;
}

export interface StockUnit {
  readonly id: string;
  readonly serialNumber: string;
  readonly sold: boolean;
  readonly ownerUserId: string | null;
  readonly soldAt: string | null;
  readonly warrantyExpiresAt: string | null;
}

export interface Category {
  readonly id: string;
  readonly name: string;
}

/** What the client needs to sign, then PUT the file, then record — mirrors the technician
 *  work-photo flow (internal/httpapi/photos.go) exactly, scoped to a product instead of a booking. */
export interface UploadSignature {
  readonly cloudName: string;
  readonly apiKey: string;
  readonly timestamp: number;
  readonly folder: string;
  readonly signature: string;
}
