import { CreditCard, MapPin, MessageSquare, Wallet } from "lucide-react";
import { Link } from "react-router";
import { useTranslation } from "@sethu/i18n";

import { Pill } from "../../components/ui/Pill";
import { formatMoney } from "../../lib/format";
import { ROUTES } from "../../routes/routes.constants";
import { CustomerSection } from "./CustomerSection";
import type { CustomerTicketRef, PaymentMethodRef, SavedAddress } from "./customers.types";

/** Wallet / credits balance (§6.24). */
export function WalletCard({ balancePaise }: { balancePaise: number }) {
  const { t } = useTranslation("adminCustomers");
  return (
    <CustomerSection icon={<Wallet />} accent="green" title={t("wallet.title")}>
      <p className="text-kpi font-semibold text-ink">{formatMoney(balancePaise)}</p>
      <p className="text-caption text-text-3">{t("wallet.caption")}</p>
    </CustomerSection>
  );
}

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

/** Payment methods — MASKED references only, never card data (§6.24). */
export function PaymentsCard({ methods }: { methods: readonly PaymentMethodRef[] }) {
  const { t } = useTranslation("adminCustomers");
  return (
    <CustomerSection icon={<CreditCard />} accent="blue" title={t("payments.title")}>
      {methods.length === 0 ? (
        <p className="text-label text-text-3">{t("payments.empty")}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {methods.map((method) => (
            <li key={method.id} className="flex items-center justify-between gap-2">
              <span className="truncate text-label text-ink">{method.label}</span>
              {method.isDefault ? <Pill tone="neutral">{t("payments.default")}</Pill> : null}
            </li>
          ))}
        </ul>
      )}
    </CustomerSection>
  );
}

/** Linked support tickets (§6.24) — each opens the ticket. */
export function TicketsCard({ tickets }: { tickets: readonly CustomerTicketRef[] }) {
  const { t } = useTranslation("adminCustomers");
  return (
    <CustomerSection icon={<MessageSquare />} accent="amber" title={t("tickets.title")}>
      {tickets.length === 0 ? (
        <p className="text-label text-text-3">{t("tickets.empty")}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {tickets.map((ticket) => (
            <li key={ticket.id}>
              <Link
                to={ROUTES.ticketDetail(ticket.id)}
                className="-mx-2 flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 transition-colors hover:bg-inset focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="truncate text-label text-ink">{ticket.subject}</span>
                <span className="shrink-0 text-caption text-text-3">{ticket.status}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </CustomerSection>
  );
}
