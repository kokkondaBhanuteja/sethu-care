import type {
  AdminProductResponse,
  CategoryResponse,
  CreateProductRequest,
  ProductImageResponse,
  SignatureResponse,
  StockUnitResponse,
  UpdateProductRequest,
} from "@sethu/api-client";

import type {
  AdminProduct,
  Category,
  ProductFormValues,
  ProductImage,
  StockUnit,
  UpdateProductInput,
  UploadSignature,
} from "./products.types";

// PURE mappers: wire shapes in, screen shapes out, no I/O — same rule every other feature's
// `*.api.map.ts` follows.

export function mapProductImage(raw: ProductImageResponse): ProductImage | null {
  if (!raw.id || !raw.url) return null;
  return { id: raw.id, url: raw.url, sortOrder: raw.sort_order ?? 0 };
}

export function mapAdminProduct(raw: AdminProductResponse): AdminProduct | null {
  if (!raw.id || !raw.brand || !raw.model || !raw.category_id) return null;
  if (typeof raw.list_price_paise !== "number") return null;

  const images = (raw.images ?? [])
    .map(mapProductImage)
    .filter((image): image is ProductImage => image !== null)
    .sort((left, right) => left.sortOrder - right.sortOrder);

  return {
    id: raw.id,
    categoryId: raw.category_id,
    brand: raw.brand,
    model: raw.model,
    warrantyMonths: raw.warranty_months ?? 0,
    listPricePaise: raw.list_price_paise,
    description: raw.description ?? "",
    isSellable: raw.is_sellable ?? false,
    images,
    availableUnits: raw.available_units ?? 0,
    totalUnits: raw.total_units ?? 0,
  };
}

export function mapStockUnit(raw: StockUnitResponse): StockUnit | null {
  if (!raw.id || !raw.serial_number) return null;
  return {
    id: raw.id,
    serialNumber: raw.serial_number,
    sold: raw.sold ?? false,
    ownerUserId: raw.owner_user_id ?? null,
    soldAt: raw.sold_at ?? null,
    warrantyExpiresAt: raw.warranty_expires_at ?? null,
  };
}

export function mapCategory(raw: CategoryResponse): Category | null {
  if (!raw.id || !raw.name) return null;
  return { id: raw.id, name: raw.name };
}

export function mapUploadSignature(raw: SignatureResponse): UploadSignature | null {
  if (!raw.cloud_name || !raw.api_key || !raw.folder || !raw.signature) return null;
  if (typeof raw.timestamp !== "number") return null;
  return {
    cloudName: raw.cloud_name,
    apiKey: raw.api_key,
    timestamp: raw.timestamp,
    folder: raw.folder,
    signature: raw.signature,
  };
}

/** Screen values → the create request. `list_price` is sent as the operator typed it — the
 *  backend's `money.FromRupees` accepts "15999" or "15999.00" either way. */
export function toCreateProductRequest(values: ProductFormValues): CreateProductRequest {
  return {
    category_id: values.categoryId,
    brand: values.brand,
    model: values.model,
    warranty_months: values.warrantyMonths,
    list_price: values.listPrice,
    description: values.description,
  };
}

/** category_id is deliberately absent — `UpdateProductRequest` has no such field (a product's
 *  category is fixed at creation in this slice; there is no re-categorise operation). */
export function toUpdateProductRequest(values: UpdateProductInput): UpdateProductRequest {
  return {
    brand: values.brand,
    model: values.model,
    warranty_months: values.warrantyMonths,
    list_price: values.listPrice,
    description: values.description,
    is_sellable: values.isSellable,
  };
}
