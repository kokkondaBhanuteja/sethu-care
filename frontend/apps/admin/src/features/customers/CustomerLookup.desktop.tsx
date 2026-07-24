import { useTranslation } from "@sethu/i18n";

import { SearchInput } from "../../components/ui/SearchInput";
import { PageMain } from "../../layouts/PageMain";
import { Topbar } from "../../layouts/Topbar";
import { CustomerResults } from "./CustomerResults";
import { useCustomerLookup } from "./useCustomerLookup";

/** §6.23 on the wider canvas: a prominent search over the PageShell rhythm, then the result list —
 *  search-first, because an admin arrives here already knowing who they need. */
export function CustomerLookupDesktop() {
  const { t } = useTranslation("adminCustomers");
  const lookup = useCustomerLookup();

  return (
    <>
      <Topbar title={t("lookup.title")} />
      <PageMain>
        <SearchInput
          value={lookup.term}
          onValueChange={lookup.setTerm}
          placeholder={t("lookup.placeholder")}
          label={t("lookup.searchLabel")}
          prominent
        />
        <CustomerResults lookup={lookup} />
      </PageMain>
    </>
  );
}
