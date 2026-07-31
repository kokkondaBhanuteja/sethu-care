import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { currentPlatform } from "@sethu/core";
import { useTranslation } from "@sethu/i18n";
import { ActionBar, AppBar, Button, MobileShell, Skeleton } from "@sethu/ui-web";

import { QueryBoundary } from "../../components/states/QueryBoundary";
import { ROUTES } from "../../routes/routes.constants";
import { useBookingDraft } from "../booking/draft.store";
import { AddressBody } from "./AddressBody";
import { AddressFormSheet } from "./AddressFormSheet";
import { fetchAddresses, saveAddress, type NewAddress } from "./address.api";

const ADDRESS_QUERY_KEY = ["addresses"] as const;

/**
 * Choose where the technician is going.
 *
 * Guarded, so a customer arriving from the Book tap has already been through sign-in — and the draft
 * store is what carried their service and variant across that detour.
 */
export function AddressScreen() {
  const { t } = useTranslation("address");
  const { t: tCommon } = useTranslation("common");
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const platform = currentPlatform();
  const [formOpen, setFormOpen] = useState(false);

  const draft = useBookingDraft((state) => state.draft);
  const isHydrated = useBookingDraft((state) => state.isHydrated);
  const setAddress = useBookingDraft((state) => state.setAddress);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const addresses = useQuery({ queryKey: ADDRESS_QUERY_KEY, queryFn: fetchAddresses });

  // Preselect the default address, or the only one. Making someone tap a single option before they can
  // continue is a tap that carries no information.
  useEffect(() => {
    if (selectedId !== null) return;
    const list = addresses.data ?? [];
    const preferred = list.find((entry) => entry.isDefault) ?? list[0];
    if (preferred) setSelectedId(preferred.id);
  }, [addresses.data, selectedId]);

  const create = useMutation({
    mutationFn: (input: NewAddress) => saveAddress(input),
    onSuccess: async (created) => {
      setFormOpen(false);
      await queryClient.invalidateQueries({ queryKey: ADDRESS_QUERY_KEY });
      // Select what they just added. They typed it in order to use it — making them then pick it out
      // of a list is the app forgetting what just happened.
      if (created) setSelectedId(created.id);
    },
  });

  // A draft is required to be here at all: without a service and a variant there is nothing to book,
  // and continuing would land on a confirm screen with nothing to confirm. Wait for hydration first so
  // a reload does not bounce a customer who does have one.
  if (isHydrated && !draft) {
    return (
      <MobileShell
        appBar={
          <AppBar
            title={t("address.select")}
            showBack
            backLabel={tCommon("actions.back")}
            onBack={() => void navigate(-1)}
          />
        }
      >
        <div className="flex flex-col items-center gap-3 px-6 py-16 text-center">
          <p className="text-base font-semibold text-ink">{t("address.select")}</p>
          <Button onClick={() => void navigate(ROUTES.home, { replace: true })}>
            {t("address.addNew")}
          </Button>
        </div>
      </MobileShell>
    );
  }

  return (
    <MobileShell
      appBar={
        <AppBar
          title={t("address.select")}
          showBack
          backLabel={tCommon("actions.back")}
          onBack={() => void navigate(-1)}
        />
      }
      platform={platform}
      actionBar={
        selectedId ? (
          <ActionBar platform={platform}>
            <Button
              className="h-12 w-full"
              onClick={() => {
                setAddress(selectedId);
                void navigate(ROUTES.confirm);
              }}
            >
              {t("address.use")}
            </Button>
          </ActionBar>
        ) : undefined
      }
    >
      <QueryBoundary
        isLoading={addresses.isPending}
        isError={addresses.isError}
        error={addresses.error}
        skeleton={<AddressSkeleton />}
        onRetry={() => void addresses.refetch()}
      >
        <AddressBody
          addresses={addresses.data ?? []}
          selectedId={selectedId}
          onSelect={setSelectedId}
          onAddNew={() => setFormOpen(true)}
        />
      </QueryBoundary>

      <AddressFormSheet
        open={formOpen}
        onOpenChange={setFormOpen}
        onSave={(input) => create.mutate(input)}
        isSaving={create.isPending}
      />
    </MobileShell>
  );
}

function AddressSkeleton() {
  return (
    <div className="flex flex-col gap-4 p-4" aria-busy="true">
      <Skeleton className="h-5 w-40" />
      {[0, 1].map((row) => (
        <Skeleton key={row} className="h-24 w-full rounded-card" />
      ))}
    </div>
  );
}
