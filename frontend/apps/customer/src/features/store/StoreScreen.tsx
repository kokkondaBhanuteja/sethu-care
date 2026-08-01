import { useNavigate } from "react-router";
import { currentPlatform } from "@sethu/core";
import { useTranslation } from "@sethu/i18n";
import { AppBar, MobileShell } from "@sethu/ui-web";

import { QueryBoundary } from "../../components/states/QueryBoundary";
import { DesktopNav } from "../../layouts/DesktopNav";
import { TabBar } from "../../layouts/TabBar";
import { ROUTES } from "../../routes/routes.constants";
import { CartLink } from "./CartLink";
import { StoreBody } from "./StoreBody";
import { StoreEmpty } from "./StoreEmpty";
import { StoreSkeleton } from "./StoreSkeleton";
import { useStore } from "./useStore";

/**
 * The store browse screen: the data-owning half.
 *
 * Reachable with NO SESSION, mirroring ../catalog/CatalogScreen — `listProducts` carries no security
 * requirement, so a customer can see what appliances are on sale before being asked to sign in.
 * "Add to cart" and checkout live one screen deeper (ProductDetailScreen and ../cart) — a session
 * is only ever required there, at checkout itself.
 */
export function StoreScreen() {
  const { t } = useTranslation("store");
  const navigate = useNavigate();
  const store = useStore();

  return (
    <MobileShell
      appBar={
        <AppBar
          title={t("browse.title")}
          actions={
            <div className="flex items-center gap-1">
              <CartLink />
              <DesktopNav className="hidden md:flex" />
            </div>
          }
        />
      }
      platform={currentPlatform()}
      tabBar={<TabBar />}
    >
      <QueryBoundary
        isLoading={store.isLoading}
        isError={store.isError}
        error={store.error}
        isEmpty={store.products.length === 0}
        skeleton={<StoreSkeleton />}
        empty={<StoreEmpty />}
        onRetry={store.refetch}
      >
        <StoreBody
          products={store.products}
          onSelectProduct={(productId) => void navigate(ROUTES.product(productId))}
        />
      </QueryBoundary>
    </MobileShell>
  );
}
