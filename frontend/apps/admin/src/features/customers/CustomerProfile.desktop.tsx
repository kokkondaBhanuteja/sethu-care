import { useTranslation } from "@sethu/i18n";

import { PageMain } from "../../layouts/PageMain";
import { Topbar } from "../../layouts/Topbar";
import { ROUTES } from "../../routes/routes.constants";
import { CustomerProfileContent } from "./CustomerProfileContent";

/** §6.24 on the wider canvas: a Customers breadcrumb, then the record over the PageShell rhythm.
 *  The customer's name (in the header) is the page h1, so the Topbar renders no heading of its own. */
export function CustomerProfileDesktop({ customerId }: { customerId: string }) {
  const { t } = useTranslation("adminCustomers");

  return (
    <>
      <Topbar
        crumbs={[{ label: t("lookup.title"), to: ROUTES.customers }, { label: t("profile.crumb") }]}
        pageRendersHeading
      />
      <PageMain>
        <CustomerProfileContent customerId={customerId} />
      </PageMain>
    </>
  );
}
