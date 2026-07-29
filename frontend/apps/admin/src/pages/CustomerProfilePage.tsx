import { useParams } from "react-router";

import { useIsDesktop } from "../hooks/useBreakpoint";
import { CustomerProfileDesktop } from "../features/customers/CustomerProfile.desktop";
import { CustomerProfileMobile } from "../features/customers/CustomerProfile.mobile";

/** `/customers/:customerId` — Customer Profile (spec §6.24). Full context for a support call: the
 *  record and its Call / Message / Block actions, on the real `/ops/customers/{id}` endpoint. */
export default function CustomerProfilePage() {
  const { customerId = "" } = useParams();
  return useIsDesktop() ? (
    <CustomerProfileDesktop customerId={customerId} />
  ) : (
    <CustomerProfileMobile customerId={customerId} />
  );
}
