import { Package, Plus } from "lucide-react";
import { useNavigate } from "react-router";
import { useTranslation } from "@sethu/i18n";

import { QueryBoundary } from "../../components/states/QueryBoundary";
import { Button } from "../../components/ui/Button";
import { DataTable, type DataTableColumn } from "../../components/ui/DataTable";
import { EmptyState } from "../../components/ui/EmptyState";
import { Pill } from "../../components/ui/Pill";
import { SkeletonList } from "../../components/ui/Skeleton";
import { Topbar } from "../../layouts/Topbar";
import { PageMain } from "../../layouts/PageMain";
import { formatMoneyWhole } from "../../lib/format";
import { ROUTES } from "../../routes/routes.constants";
import { useProducts } from "./useProducts";
import type { AdminProduct } from "./products.types";

/** Desktop: a scannable table, because an operator here is picking one product to edit or restock
 *  out of a catalogue, not reading one record closely (the same reasoning DataTable's own docs
 *  give for every list in this console). */
export function ProductsListDesktop() {
  const { t } = useTranslation("adminProducts");
  const navigate = useNavigate();
  const query = useProducts();

  const columns: DataTableColumn<AdminProduct>[] = [
    {
      id: "product",
      header: t("list.columnProduct"),
      render: (product) => (
        <span className="font-medium">
          {product.brand} {product.model}
        </span>
      ),
    },
    {
      id: "price",
      header: t("list.columnPrice"),
      numeric: true,
      render: (product) => formatMoneyWhole(product.listPricePaise),
    },
    {
      id: "stock",
      header: t("list.columnStock"),
      numeric: true,
      render: (product) =>
        t("list.stockCount", { available: product.availableUnits, total: product.totalUnits }),
    },
    {
      id: "status",
      header: t("list.columnStatus"),
      render: (product) => (
        <Pill tone={product.isSellable ? "success" : "neutral"}>
          {product.isSellable ? t("list.statusSellable") : t("list.statusDraft")}
        </Pill>
      ),
    },
  ];

  return (
    <>
      <Topbar
        title={t("list.title")}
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
      />
      <PageMain>
        <QueryBoundary
          query={query}
          skeleton={<SkeletonList rows={6} label={t("list.loading")} />}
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
        >
          {(products) => (
            <DataTable
              caption={t("list.title")}
              columns={columns}
              rows={products}
              rowKey={(product) => product.id}
              onRowClick={(product) => void navigate(ROUTES.productDetail(product.id))}
            />
          )}
        </QueryBoundary>
      </PageMain>
    </>
  );
}
