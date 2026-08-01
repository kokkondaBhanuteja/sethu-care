import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { currentPlatform } from "@sethu/core";
import { formatPaise } from "@sethu/domain";
import { useTranslation } from "@sethu/i18n";
import { ActionBar, AppBar, Button, MobileShell, Skeleton } from "@sethu/ui-web";

import { QueryBoundary } from "../../components/states/QueryBoundary";
import { ROUTES } from "../../routes/routes.constants";
import { useBookingDraft } from "../booking/draft.store";
import { ServiceDetailBody } from "./ServiceDetailBody";
import { fetchService } from "./catalog.api";
import type { CatalogVariant } from "./catalog.types";
import { CATALOG_QUERY_KEYS } from "./catalog.constants";

/**
 * One service, and the Book decision.
 *
 * Still ANONYMOUS. The sign-in wall is at the Book tap, not here — a customer should be able to read
 * the whole offer and its price before being asked for a phone number.
 */
export function ServiceDetailScreen() {
  const { serviceId = "" } = useParams();
  const navigate = useNavigate();
  const { t, i18n } = useTranslation("catalog");
  const { t: tBooking } = useTranslation("booking");
  const { t: tCommon } = useTranslation("common");
  const [selectedVariantId, setSelectedVariantId] = useState<string | null>(null);
  const startDraft = useBookingDraft((state) => state.start);
  const platform = currentPlatform();

  const service = useQuery({
    // The language is part of the KEY, not just the fetch: inclusions are resolved to one language in
    // the mapper, so a cached English copy must not survive a switch to Telugu.
    queryKey: CATALOG_QUERY_KEYS.service(serviceId, i18n.language),
    queryFn: () => fetchService(serviceId, i18n.language),
    enabled: serviceId.length > 0,
  });

  // Preselect the cheapest variant once the service lands. A radio group with nothing chosen makes the
  // customer act before they can act, and the lowest price is the honest default given the card they
  // tapped advertised "from ₹X".
  const cheapestId = cheapestVariantId(service.data?.variants ?? []);

  useEffect(() => {
    if (selectedVariantId === null && cheapestId) setSelectedVariantId(cheapestId);
  }, [cheapestId, selectedVariantId]);

  const selected = service.data?.variants.find((variant) => variant.id === selectedVariantId);

  return (
    <MobileShell
      appBar={
        <AppBar
          title={service.data?.name ?? t("home.ourServices")}
          showBack
          backLabel={tCommon("actions.back")}
          onBack={() => void navigate(-1)}
        />
      }
      platform={platform}
      actionBar={
        // The bar appears only once there is something to book. Rendering a disabled button while the
        // service is still loading advertises an action against data nobody has seen yet.
        selected ? (
          <ActionBar
            platform={platform}
            caption={tBooking("book.total", { amount: formatPaise(selected.pricePaise) })}
          >
            <Button
              className="h-12 w-full"
              onClick={() => {
                // Persist the choice BEFORE navigating. /address is guarded, so an anonymous customer
                // is about to be sent through sign-in — a full route change that in-memory state does
                // not survive if the WebView is evicted while they read the SMS. Without this they
                // return signed in to a confirm screen with nothing selected.
                startDraft({
                  serviceId: service.data?.id ?? "",
                  serviceName: service.data?.name ?? "",
                  variantId: selected.id,
                  variantName: selected.name,
                  pricePaise: selected.pricePaise,
                });
                void navigate(ROUTES.address);
              }}
            >
              {tBooking("book.cta")}
            </Button>
          </ActionBar>
        ) : undefined
      }
    >
      <QueryBoundary
        isLoading={service.isPending}
        isError={service.isError}
        error={service.error}
        skeleton={<ServiceDetailSkeleton />}
        onRetry={() => void service.refetch()}
      >
        {service.data ? (
          <ServiceDetailBody
            service={service.data}
            selectedVariantId={selectedVariantId}
            onSelectVariant={setSelectedVariantId}
          />
        ) : (
          // The read SUCCEEDED and returned nothing usable — a service that does not exist, or one the
          // mappers refused. Not an error state: nothing failed, the thing simply is not there.
          <div className="flex flex-col items-center gap-2 px-6 py-16 text-center">
            <p className="text-base font-semibold text-ink">{tCommon("notFound.title")}</p>
            <p className="max-w-xs text-sm text-muted">{tCommon("notFound.subtitle")}</p>
          </div>
        )}
      </QueryBoundary>
    </MobileShell>
  );
}

/** One pass, no nested lookup. Returns null for a service with no variants — nothing to preselect. */
function cheapestVariantId(variants: CatalogVariant[]): string | null {
  let cheapest: CatalogVariant | null = null;
  for (const variant of variants) {
    if (cheapest === null || variant.pricePaise < cheapest.pricePaise) cheapest = variant;
  }
  return cheapest?.id ?? null;
}

function ServiceDetailSkeleton() {
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-5 pb-4" aria-busy="true">
      {/* Mirrors ServiceDetailBody's hero, so loading does not visibly resize into data. */}
      <Skeleton className="w-full rounded-none sm:rounded-card" style={{ aspectRatio: 16 / 9 }} />
      <div className="flex flex-col gap-5 px-4 sm:px-0">
        <Skeleton className="h-6 w-52" />
        <div className="flex flex-col gap-2">
          <Skeleton className="h-3 w-full" />
          <Skeleton className="h-3 w-4/5" />
        </div>
        <Skeleton className="h-4 w-32" />
        {[0, 1].map((row) => (
          <Skeleton key={row} className="h-14 w-full rounded-card" />
        ))}
      </div>
    </div>
  );
}
