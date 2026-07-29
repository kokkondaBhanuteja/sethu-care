import { MapPin } from "lucide-react";
import { useTranslation } from "@sethu/i18n";

import { CustomerSection } from "./CustomerSection";
import type { SavedAddress } from "./customers.types";

// The profile's aside. The artifact draws four cards here — wallet, addresses, payments, tickets —
// and only Addresses survives: `/ops/customers/{id}` carries saved addresses and nothing else of
// the four. There is no wallet or credit ledger for a customer, no stored payment instrument (the
// gateway holds per-transaction records, not a vault), and no ticket table anywhere in the system.
// A card that could only render invented data does not belong on a support operator's screen.

/** Saved addresses (§6.24). */
export function AddressesCard({ addresses }: { addresses: readonly SavedAddress[] }) {
  const { t } = useTranslation("adminCustomers");
  return (
    <CustomerSection icon={<MapPin />} accent="teal" title={t("addresses.title")}>
      {addresses.length === 0 ? (
        <p className="text-label text-text-3">{t("addresses.empty")}</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {addresses.map((address) => (
            <li key={address.id}>
              <span className="block text-label font-medium text-ink">{address.label}</span>
              <span className="block text-caption text-text-3">
                {address.line} · {address.area}
              </span>
            </li>
          ))}
        </ul>
      )}
    </CustomerSection>
  );
}
