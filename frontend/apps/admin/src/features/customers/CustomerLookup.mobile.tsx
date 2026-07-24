import { useTranslation } from "@sethu/i18n";

import { SearchInput } from "../../components/ui/SearchInput";
import { MobileAppBar } from "../../layouts/MobileAppBar";
import { MobileScroll } from "../../layouts/PageMain";
import { CustomerResults } from "./CustomerResults";
import { useCustomerLookup } from "./useCustomerLookup";

/** §6.23 on the phone: the search box pinned above the scrolling results, reached from the More
 *  menu, so the bar carries a back affordance. */
export function CustomerLookupMobile() {
  const { t } = useTranslation("adminCustomers");
  const lookup = useCustomerLookup();

  return (
    <>
      <MobileAppBar title={t("lookup.title")} showBack />
      <MobileScroll padFor="tabbar">
        <div className="flex flex-col gap-4 px-4 py-4">
          <SearchInput
            value={lookup.term}
            onValueChange={lookup.setTerm}
            placeholder={t("lookup.placeholder")}
            label={t("lookup.searchLabel")}
          />
          <CustomerResults lookup={lookup} />
        </div>
      </MobileScroll>
    </>
  );
}
