import {
  listCategories,
  opsCreateProduct,
  opsGetProduct,
  opsListProducts,
  opsListStock,
  opsReceiveStock,
  opsRecordProductImage,
  opsSignProductImageUpload,
  opsUpdateProduct,
} from "@sethu/api-client";

import { env } from "../../lib/env";
import { normalizeError } from "../../lib/http/apiError";
import {
  mapAdminProduct,
  mapCategory,
  mapStockUnit,
  mapUploadSignature,
  toCreateProductRequest,
  toUpdateProductRequest,
} from "./products.api.map";
import {
  createProductMock,
  fetchCategoriesMock,
  fetchProductMock,
  fetchProductsMock,
  fetchStockMock,
  receiveStockMock,
  recordProductImageMock,
  signProductImageUploadMock,
  updateProductMock,
} from "./products.mock";
import type {
  AdminProduct,
  Category,
  ProductFormValues,
  StockUnit,
  UpdateProductInput,
  UploadSignature,
} from "./products.types";

// The one boundary between the Products screens and their data. `/ops/products*` is REAL
// (backend internal/httpapi/admin_products.go, slice C1): with mocks off every read is sdk call
// → pure mapper → feature types, and every write goes straight to the same endpoints the mocks
// stand in for. There is no Idempotency-Key here — unlike the booking-actions family, none of
// these endpoints require one (creating a duplicate draft or receiving stock twice are both
// operator mistakes recoverable by editing/deleting the row, not double-spends).

async function call<TResult>(run: () => Promise<TResult>, failure: string): Promise<TResult> {
  try {
    return await run();
  } catch (thrown) {
    throw normalizeError(thrown, failure);
  }
}

export async function fetchProducts(signal?: AbortSignal): Promise<readonly AdminProduct[]> {
  return call(async () => {
    if (env.useMocks) return await fetchProductsMock(signal);

    const result = await opsListProducts({ signal });
    if (result.data === undefined) throw result.response;
    return (result.data.products ?? [])
      .map(mapAdminProduct)
      .filter((product): product is AdminProduct => product !== null);
  }, "The product list could not be loaded.");
}

export async function fetchProduct(productId: string, signal?: AbortSignal): Promise<AdminProduct> {
  return call(async () => {
    if (env.useMocks) return await fetchProductMock(productId, signal);

    const result = await opsGetProduct({ path: { id: productId }, signal });
    if (result.data === undefined) throw result.response;
    const product = mapAdminProduct(result.data);
    if (!product) throw new Error("malformed product response");
    return product;
  }, "That product could not be loaded.");
}

/** The public, unauthenticated category list — the same read the customer catalogue browses with
 *  (internal/httpapi/catalog.go's listCategories). Products belong to a category, and there is no
 *  admin-only category endpoint to duplicate it with. */
export async function fetchCategories(signal?: AbortSignal): Promise<readonly Category[]> {
  return call(async () => {
    if (env.useMocks) return await fetchCategoriesMock(signal);

    const result = await listCategories({ signal });
    if (result.data === undefined) throw result.response;
    return (result.data.categories ?? [])
      .map(mapCategory)
      .filter((category): category is Category => category !== null);
  }, "The category list could not be loaded.");
}

export async function createProduct(values: ProductFormValues): Promise<AdminProduct> {
  return call(async () => {
    if (env.useMocks) return await createProductMock(values);

    const result = await opsCreateProduct({ body: toCreateProductRequest(values) });
    if (result.data === undefined) throw result.response;
    const product = mapAdminProduct(result.data);
    if (!product) throw new Error("malformed product response");
    return product;
  }, "The product could not be created.");
}

export async function updateProduct(
  productId: string,
  values: UpdateProductInput,
): Promise<AdminProduct> {
  return call(async () => {
    if (env.useMocks) return await updateProductMock(productId, values);

    const result = await opsUpdateProduct({
      path: { id: productId },
      body: toUpdateProductRequest(values),
    });
    if (result.data === undefined) throw result.response;
    const product = mapAdminProduct(result.data);
    if (!product) throw new Error("malformed product response");
    return product;
  }, "The product could not be saved.");
}

export async function signProductImageUpload(productId: string): Promise<UploadSignature> {
  return call(async () => {
    if (env.useMocks) return await signProductImageUploadMock();

    const result = await opsSignProductImageUpload({ path: { id: productId } });
    if (result.data === undefined) throw result.response;
    const signature = mapUploadSignature(result.data);
    if (!signature) throw new Error("malformed signature response");
    return signature;
  }, "The photo upload could not be started.");
}

/** Records an image AFTER the client has already PUT the file straight to Cloudinary using the
 *  signature above — the bytes never pass through this server (mirrors photos.go exactly). */
export async function recordProductImage(
  productId: string,
  upload: { publicId: string; version: string; signature: string },
): Promise<AdminProduct> {
  return call(async () => {
    if (env.useMocks) return await recordProductImageMock(productId);

    const result = await opsRecordProductImage({
      path: { id: productId },
      body: { public_id: upload.publicId, version: upload.version, signature: upload.signature },
    });
    if (result.data === undefined) throw result.response;
    return await fetchProduct(productId);
  }, "That photo could not be recorded.");
}

export async function fetchStock(
  productId: string,
  signal?: AbortSignal,
): Promise<readonly StockUnit[]> {
  return call(async () => {
    if (env.useMocks) return await fetchStockMock(productId, signal);

    const result = await opsListStock({ path: { id: productId }, signal });
    if (result.data === undefined) throw result.response;
    return (result.data.units ?? [])
      .map(mapStockUnit)
      .filter((unit): unit is StockUnit => unit !== null);
  }, "The stock list could not be loaded.");
}

export async function receiveStock(
  productId: string,
  serialNumbers: readonly string[],
): Promise<readonly StockUnit[]> {
  return call(async () => {
    if (env.useMocks) return await receiveStockMock(productId, serialNumbers);

    const result = await opsReceiveStock({
      path: { id: productId },
      body: { serial_numbers: [...serialNumbers] },
    });
    if (result.data === undefined) throw result.response;
    return (result.data.units ?? [])
      .map(mapStockUnit)
      .filter((unit): unit is StockUnit => unit !== null);
  }, "That stock could not be received.");
}
