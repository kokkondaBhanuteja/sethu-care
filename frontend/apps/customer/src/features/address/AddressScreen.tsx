import { useNavigate } from "react-router";
import { currentPlatform } from "@sethu/core";
import { useTranslation } from "@sethu/i18n";
import { ActionBar, AppBar, Button, MobileShell } from "@sethu/ui-web";

import { AddressPicker } from "../../components/address/AddressPicker";
import { useAddressPicker } from "../../queries/useAddressPicker";
import { ROUTES } from "../../routes/routes.constants";
import { useBookingDraft } from "../booking/draft.store";

/**
 * Choose where the technician is going.
 *
 * Guarded, so a customer arriving from the Book tap has already been through sign-in — and the draft
 * store is what carried their service and variant across that detour.
 *
 * The list, the add-address sheet and the four data states are `components/address/AddressPicker`,
 * shared with the appliance store's checkout (features/cart/CartScreen). What stays HERE is the only
 * part that is about booking: the draft guard, and where "Use this address" goes next.
 */
export function AddressScreen() {
  const { t } = useTranslation("address");
  const { t: tCommon } = useTranslation("common");
  const navigate = useNavigate();
  const platform = currentPlatform();

  const draft = useBookingDraft((state) => state.draft);
  const isHydrated = useBookingDraft((state) => state.isHydrated);
  const setAddress = useBookingDraft((state) => state.setAddress);

  const picker = useAddressPicker();

  const appBar = (
    <AppBar
      title={t("address.select")}
      showBack
      backLabel={tCommon("actions.back")}
      onBack={() => void navigate(-1)}
    />
  );

  // A draft is required to be here at all: without a service and a variant there is nothing to book,
  // and continuing would land on a confirm screen with nothing to confirm. Wait for hydration first so
  // a reload does not bounce a customer who does have one.
  if (isHydrated && !draft) {
    return (
      <MobileShell appBar={appBar}>
        <div className="flex flex-col items-center gap-3 px-6 py-16 text-center">
          <p className="text-base font-semibold text-ink">{t("address.select")}</p>
          <Button onClick={() => void navigate(ROUTES.home, { replace: true })}>
            {t("address.addNew")}
          </Button>
        </div>
      </MobileShell>
    );
  }

  const selectedId = picker.selectedId;

  return (
    <MobileShell
      appBar={appBar}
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
      <AddressPicker picker={picker} />
    </MobileShell>
  );
}
