import { useIsDesktop } from "../hooks/useBreakpoint";
import { CustomerLookupDesktop } from "../features/customers/CustomerLookup.desktop";
import { CustomerLookupMobile } from "../features/customers/CustomerLookup.mobile";

/** `/customers` — Customer Lookup (spec §6.23). Search-first: find a customer while they are on the
 *  phone. Two shells over one `useCustomerLookup` hook, on the real `/ops/customers` endpoint. */
export default function CustomerLookupPage() {
  return useIsDesktop() ? <CustomerLookupDesktop /> : <CustomerLookupMobile />;
}
