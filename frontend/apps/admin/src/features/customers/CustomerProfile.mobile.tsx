import { useTranslation } from "@sethu/i18n";

import { MobileAppBar } from "../../layouts/MobileAppBar";
import { MobileScroll } from "../../layouts/PageMain";
import { CustomerProfileContent } from "./CustomerProfileContent";

/** §6.24 on the phone: the record stacked under a back-affording app bar. */
export function CustomerProfileMobile({ customerId }: { customerId: string }) {
  const { t } = useTranslation("adminCustomers");

  return (
    <>
      <MobileAppBar title={t("profile.title")} showBack />
      <MobileScroll padFor="tabbar">
        <div className="px-4 py-4">
          <CustomerProfileContent customerId={customerId} />
        </div>
      </MobileScroll>
    </>
  );
}
