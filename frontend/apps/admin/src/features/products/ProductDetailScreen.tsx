import { useNavigate } from "react-router";
import { useTranslation } from "@sethu/i18n";
import { paiseToRupeeString } from "@sethu/domain";

import { QueryBoundary } from "../../components/states/QueryBoundary";
import { SkeletonList } from "../../components/ui/Skeleton";
import { Topbar } from "../../layouts/Topbar";
import { PageMain } from "../../layouts/PageMain";
import { ROUTES } from "../../routes/routes.constants";
import { ProductForm } from "./ProductForm";
import { ProductImages } from "./ProductImages";
import { ProductStock } from "./ProductStock";
import { useProduct } from "./useProduct";
import type { AdminProduct, ProductFormValues } from "./products.types";

export interface ProductDetailScreenProps {
  /** Null when creating a new product — see useProduct's own doc for why the query is then null too. */
  productId: string | null;
}

const EMPTY_FORM_VALUES: ProductFormValues = {
  categoryId: "",
  brand: "",
  model: "",
  warrantyMonths: 12,
  listPrice: "",
  description: "",
};

/**
 * The one screen for both create and edit — desktop-only by route (`SurfaceGuard` in
 * `routes/AppRoutes.tsx`), so there is no mobile variant to keep in step: creating a product,
 * uploading photos and typing a batch of serial numbers is desk work (spec §1.5's own reasoning
 * for every other screen in this "Finance & config" group).
 */
export function ProductDetailScreen({ productId }: ProductDetailScreenProps) {
  const { t } = useTranslation("adminProducts");
  const navigate = useNavigate();
  const product = useProduct(productId);

  const toFormValues = (entry: AdminProduct): ProductFormValues => ({
    categoryId: entry.categoryId,
    brand: entry.brand,
    model: entry.model,
    warrantyMonths: entry.warrantyMonths,
    listPrice: paiseToRupeeString(entry.listPricePaise),
    description: entry.description,
  });

  return (
    <>
      <Topbar title={productId ? t("form.editTitle") : t("form.newTitle")} />
      <PageMain>
        {productId === null ? (
          <ProductForm
            mode="create"
            categories={product.categoriesQuery.data ?? []}
            initialValues={EMPTY_FORM_VALUES}
            initialIsSellable={false}
            hasImage={false}
            isSaving={product.isSaving}
            onCreate={async (values) => {
              const created = await product.submitCreate(values);
              if (created) void navigate(ROUTES.productDetail(created.id));
            }}
            onUpdate={() => {}}
          />
        ) : product.query === null ? null : (
          <QueryBoundary
            query={product.query}
            skeleton={<SkeletonList rows={5} label={t("list.loading")} />}
          >
            {(entry) => (
              <div className="flex flex-col gap-s5">
                <ProductForm
                  mode="edit"
                  categories={product.categoriesQuery.data ?? []}
                  initialValues={toFormValues(entry)}
                  initialIsSellable={entry.isSellable}
                  hasImage={entry.images.length > 0}
                  isSaving={product.isSaving}
                  onCreate={() => {}}
                  onUpdate={(values) => void product.submitUpdate(values)}
                />
                <ProductImages
                  images={entry.images}
                  isUploading={product.isUploadingImage}
                  onUpload={(file) => void product.uploadImage(file)}
                />
                <ProductStock
                  units={product.stockQuery?.data ?? []}
                  isReceiving={product.isReceivingStock}
                  onReceive={(serials) => void product.submitReceiveStock(serials)}
                />
              </div>
            )}
          </QueryBoundary>
        )}
      </PageMain>
    </>
  );
}
