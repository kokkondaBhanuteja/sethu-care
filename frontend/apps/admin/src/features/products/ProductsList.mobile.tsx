import { Package, Plus } from "lucide-react";
import { useNavigate } from "react-router";
import { useTranslation } from "@sethu/i18n";

import { QueryBoundary } from "../../components/states/QueryBoundary";
import { Button } from "../../components/ui/Button";
import { Card, CardList } from "../../components/ui/Card";
import { EmptyState } from "../../components/ui/EmptyState";
import { Pill } from "../../components/ui/Pill";
import { SkeletonList } from "../../components/ui/Skeleton";
import { MobileAppBar } from "../../layouts/MobileAppBar";
import { MobileScroll } from "../../layouts/PageMain";
import { formatMoneyWhole } from "../../lib/format";
import { ROUTES } from "../../routes/routes.constants";
import { useProducts } from "./useProducts";
import type { AdminProduct } from "./products.types";

/** Mobile: stacked cards — the same records the desktop table scans, restacked for a thumb rather
 *  than squeezed into a horizontally-scrolling table. */
export function ProductsListMobile() {
  const { t } = useTranslation("adminProducts");
  const navigate = useNavigate();
  const query = useProducts();

  return (
    <>
      <MobileAppBar
        title={t("list.title")}
        actions={
          <Button
            variant="text"
            size="inline"
            iconStart={Plus}
            aria-label={t("list.newProduct")}
            onClick={() => void navigate(ROUTES.productNew)}
          />
        }
      />
      <MobileScroll padFor="tabbar" className="px-s4 pt-s3">
        <QueryBoundary
          query={query}
          skeleton={<SkeletonList rows={5} rowClassName="h-row-72" label={t("list.loading")} />}
          isEmpty={(products) => products.length === 0}
          empty={
            <EmptyState
              icon={Package}
              title={t("list.emptyTitle")}
              body={t("list.emptyBody")}
              actions={
                <Button
                  variant="primary"
                  size="section"
                  iconStart={Plus}
                  onClick={() => void navigate(ROUTES.productNew)}
                >
                  {t("list.newProduct")}
                </Button>
              }
              grow
            />
          }
          grow
        >
          {(products) => (
            <CardList>
              {products.map((product) => (
                <ProductRow
                  key={product.id}
                  product={product}
                  onClick={() => void navigate(ROUTES.productDetail(product.id))}
                />
              ))}
            </CardList>
          )}
        </QueryBoundary>
      </MobileScroll>
    </>
  );
}

function ProductRow({ product, onClick }: { product: AdminProduct; onClick: () => void }) {
  const { t } = useTranslation("adminProducts");

  return (
    <Card onClick={onClick} role="button" tabIndex={0} className="flex flex-col gap-2">
      <div className="flex items-start justify-between gap-3">
        <span className="font-medium">
          {product.brand} {product.model}
        </span>
        <Pill tone={product.isSellable ? "success" : "neutral"}>
          {product.isSellable ? t("list.statusSellable") : t("list.statusDraft")}
        </Pill>
      </div>
      <div className="flex items-center justify-between text-caption text-text-2">
        <span>{formatMoneyWhole(product.listPricePaise)}</span>
        <span>
          {t("list.stockCount", { available: product.availableUnits, total: product.totalUnits })}
        </span>
      </div>
    </Card>
  );
}
