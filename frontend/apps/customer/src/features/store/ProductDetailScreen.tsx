import { useNavigate, useParams } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { currentPlatform } from "@sethu/core";
import { useTranslation } from "@sethu/i18n";
import { AppBar, MobileShell, Skeleton } from "@sethu/ui-web";

import { QueryBoundary } from "../../components/states/QueryBoundary";
import { ProductDetailBody } from "./ProductDetailBody";
import { fetchProduct } from "./store.api";
import { STORE_QUERY_KEYS } from "./store.constants";

/**
 * One product, still ANONYMOUS — mirrors ../catalog/ServiceDetailScreen. No ActionBar, no Book/Buy
 * button: this is slice C1 (catalogue, images, browsing). Cart and checkout are C2.
 */
export function ProductDetailScreen() {
  const { productId = "" } = useParams();
  const navigate = useNavigate();
  const { t } = useTranslation("store");
  const { t: tCommon } = useTranslation("common");

  const product = useQuery({
    queryKey: STORE_QUERY_KEYS.product(productId),
    queryFn: () => fetchProduct(productId),
    enabled: productId.length > 0,
  });

  return (
    <MobileShell
      appBar={
        <AppBar
          title={product.data ? `${product.data.brand} ${product.data.model}` : t("browse.title")}
          showBack
          backLabel={tCommon("actions.back")}
          onBack={() => void navigate(-1)}
        />
      }
      platform={currentPlatform()}
    >
      <QueryBoundary
        isLoading={product.isPending}
        isError={product.isError}
        error={product.error}
        skeleton={<ProductDetailSkeleton />}
        onRetry={() => void product.refetch()}
      >
        {product.data ? (
          <ProductDetailBody product={product.data} />
        ) : (
          // The read SUCCEEDED and returned nothing usable — same "not an error" reasoning as
          // ServiceDetailScreen: nothing failed, the record simply is not there (or its mapper
          // refused it).
          <div className="flex flex-col items-center gap-2 px-6 py-16 text-center">
            <p className="text-base font-semibold text-ink">{tCommon("notFound.title")}</p>
            <p className="max-w-xs text-sm text-muted">{tCommon("notFound.subtitle")}</p>
          </div>
        )}
      </QueryBoundary>
    </MobileShell>
  );
}

function ProductDetailSkeleton() {
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-5 pb-4" aria-busy="true">
      {/* Mirrors ProductDetailBody's hero, so loading does not visibly resize into data. */}
      <Skeleton className="w-full rounded-none sm:rounded-card" style={{ aspectRatio: 16 / 9 }} />
      <div className="flex flex-col gap-5 px-4 sm:px-0">
        <Skeleton className="h-6 w-52" />
        <div className="flex flex-col gap-2">
          <Skeleton className="h-3 w-full" />
          <Skeleton className="h-3 w-4/5" />
        </div>
        <Skeleton className="h-16 w-full rounded-card" />
      </div>
    </div>
  );
}
