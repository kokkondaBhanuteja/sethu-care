import { useState } from "react";
import { useMutation, useQuery, useQueryClient, type UseQueryResult } from "@tanstack/react-query";
import { useTranslation } from "@sethu/i18n";

import { showToast } from "../../lib/toast/toastStore";
import {
  createProduct,
  fetchCategories,
  fetchProduct,
  fetchStock,
  receiveStock,
  recordProductImage,
  signProductImageUpload,
  updateProduct,
} from "./products.api";
import { uploadToCloudinary } from "./products.cloudinary";
import { PRODUCT_QUERY_KEYS } from "./products.constants";
import type {
  AdminProduct,
  Category,
  ProductFormValues,
  StockUnit,
  UpdateProductInput,
} from "./products.types";

export interface UseProductResult {
  /** Absent when creating a new product — there is nothing to read yet. */
  readonly query: UseQueryResult<AdminProduct> | null;
  readonly categoriesQuery: UseQueryResult<readonly Category[]>;
  readonly stockQuery: UseQueryResult<readonly StockUnit[]> | null;
  readonly isSaving: boolean;
  readonly isUploadingImage: boolean;
  readonly isReceivingStock: boolean;
  submitCreate: (values: ProductFormValues) => Promise<AdminProduct | null>;
  submitUpdate: (values: UpdateProductInput) => Promise<boolean>;
  /** Signs, uploads straight to Cloudinary, then records — one call for the screen to await. */
  uploadImage: (file: File) => Promise<boolean>;
  submitReceiveStock: (serialNumbers: readonly string[]) => Promise<boolean>;
}

/**
 * The product detail screen's whole data surface: the read (when editing), the category list
 * (every form needs it), the stock list (when editing), and every mutation. `productId` is null
 * while creating — the query and stockQuery are then null too, since there is nothing to fetch yet.
 *
 * Every mutation here lets a failure propagate to `lib/query/queryClient.ts`'s global
 * mutation-error → toast bridge rather than raising a second toast of its own (the same contract
 * `features/customers/useCustomerProfile.ts` follows) — `submit*`/`uploadImage` only catch to turn
 * a rejection into `false` so the calling screen knows to keep its form open, and toast on SUCCESS
 * themselves, since the bridge is error-only.
 */
export function useProduct(productId: string | null): UseProductResult {
  const { t } = useTranslation("adminProducts");
  const queryClient = useQueryClient();
  const [isUploadingImage, setIsUploadingImage] = useState(false);

  const query = useQuery({
    queryKey: PRODUCT_QUERY_KEYS.detail(productId ?? ""),
    queryFn: ({ signal }) => fetchProduct(productId ?? "", signal),
    enabled: productId !== null,
  });

  const categoriesQuery = useQuery({
    queryKey: PRODUCT_QUERY_KEYS.categories,
    queryFn: ({ signal }) => fetchCategories(signal),
  });

  const stockQuery = useQuery({
    queryKey: PRODUCT_QUERY_KEYS.stock(productId ?? ""),
    queryFn: ({ signal }) => fetchStock(productId ?? "", signal),
    enabled: productId !== null,
  });

  const invalidateProduct = async () => {
    await queryClient.invalidateQueries({ queryKey: PRODUCT_QUERY_KEYS.list });
    if (productId) {
      await queryClient.invalidateQueries({ queryKey: PRODUCT_QUERY_KEYS.detail(productId) });
    }
  };

  const createMutation = useMutation({ mutationFn: createProduct });
  const updateMutation = useMutation({
    mutationFn: (values: UpdateProductInput) => updateProduct(productId ?? "", values),
  });
  const receiveStockMutation = useMutation({
    mutationFn: (serialNumbers: readonly string[]) => receiveStock(productId ?? "", serialNumbers),
  });

  const submitCreate = async (values: ProductFormValues): Promise<AdminProduct | null> => {
    try {
      const created = await createMutation.mutateAsync(values);
      await queryClient.invalidateQueries({ queryKey: PRODUCT_QUERY_KEYS.list });
      showToast({ message: t("form.create"), tone: "success" });
      return created;
    } catch {
      return null;
    }
  };

  const submitUpdate = async (values: UpdateProductInput): Promise<boolean> => {
    try {
      await updateMutation.mutateAsync(values);
      await invalidateProduct();
      showToast({ message: t("form.save"), tone: "success" });
      return true;
    } catch {
      return false;
    }
  };

  const uploadImage = async (file: File): Promise<boolean> => {
    if (!productId) return false;
    setIsUploadingImage(true);
    try {
      const signature = await signProductImageUpload(productId);
      const uploaded = await uploadToCloudinary(file, signature);
      await recordProductImage(productId, uploaded);
      await invalidateProduct();
      return true;
    } catch {
      // Cloudinary's own leg of this flow (uploadToCloudinary) is not an ApiError, so the global
      // bridge cannot describe it usefully — this is the one path here that raises its own toast.
      showToast({ message: t("images.uploadFailed"), tone: "danger" });
      return false;
    } finally {
      setIsUploadingImage(false);
    }
  };

  const submitReceiveStock = async (serialNumbers: readonly string[]): Promise<boolean> => {
    try {
      await receiveStockMutation.mutateAsync(serialNumbers);
      await invalidateProduct();
      if (productId) {
        await queryClient.invalidateQueries({ queryKey: PRODUCT_QUERY_KEYS.stock(productId) });
      }
      showToast({ message: t("stock.receiveButton"), tone: "success" });
      return true;
    } catch {
      return false;
    }
  };

  return {
    query: productId === null ? null : query,
    categoriesQuery,
    stockQuery: productId === null ? null : stockQuery,
    isSaving: createMutation.isPending || updateMutation.isPending,
    isUploadingImage,
    isReceivingStock: receiveStockMutation.isPending,
    submitCreate,
    submitUpdate,
    uploadImage,
    submitReceiveStock,
  };
}
