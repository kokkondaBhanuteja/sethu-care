import { useNavigate } from "react-router";
import { currentPlatform } from "@sethu/core";
import { useTranslation } from "@sethu/i18n";
import { AppBar, MobileShell } from "@sethu/ui-web";

import { QueryBoundary } from "../../components/states/QueryBoundary";
import { DesktopNav } from "../../layouts/DesktopNav";
import { TabBar } from "../../layouts/TabBar";
import { ROUTES } from "../../routes/routes.constants";
import { CatalogBody } from "./CatalogBody";
import { CatalogSkeleton } from "./CatalogSkeleton";
import { useCatalog } from "./useCatalog";

/**
 * The browse screen: the data-owning half.
 *
 * Reachable with NO SESSION. Both catalog reads are unauthenticated, so someone can see whether we
 * offer what they need before being asked to make an account — the sign-in wall comes at the Book tap,
 * not at the door.
 */
export function CatalogScreen() {
  const { t } = useTranslation("catalog");
  const navigate = useNavigate();
  const catalog = useCatalog();

  return (
    <MobileShell
      appBar={
        <AppBar
          title={t("home.categoriesTitle")}
          actions={<DesktopNav className="hidden md:flex" />}
        />
      }
      platform={currentPlatform()}
      tabBar={<TabBar />}
    >
      {/* DELIBERATELY NO `isEmpty`/`empty` HERE. The boundary renders its empty state INSTEAD of the
          body, which would take the search input off screen with it — leaving a customer whose search
          matched nothing looking at "no results" with no way to clear the term that caused it. Empty
          is the body's own business, because the body owns the search box. The boundary still handles
          loading and error, which genuinely replace the whole screen. */}
      <QueryBoundary
        isLoading={catalog.isLoading}
        isError={catalog.isError}
        error={catalog.error}
        skeleton={<CatalogSkeleton />}
        onRetry={catalog.refetch}
      >
        <CatalogBody
          sections={catalog.sections}
          query={catalog.query}
          onQueryChange={catalog.setQuery}
          onSelectService={(serviceId) => void navigate(ROUTES.service(serviceId))}
        />
      </QueryBoundary>
    </MobileShell>
  );
}
