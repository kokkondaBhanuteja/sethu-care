import { ChevronRight } from "lucide-react";
import { Link } from "react-router";
import { useTranslation } from "@sethu/i18n";

import { Avatar } from "../../components/ui/Avatar";
import { Icon } from "../../components/ui/Icon";
import { formatDateShort, formatMoneyCompact } from "../../lib/format";
import { ROUTES } from "../../routes/routes.constants";
import { CustomerFlags } from "./CustomerFlags";
import type { CustomerSummary } from "./customers.types";

export interface CustomerResultRowProps {
  customer: CustomerSummary;
  /** Called when the row is opened, so it can be recorded as a recent lookup. */
  onOpen: (customer: CustomerSummary) => void;
}

/** One lookup result — identity, masked phone, the money/volume facts, and the loud flags (§6.23).
 *  The whole row links to the profile, where the full number is revealed. */
export function CustomerResultRow({ customer, onOpen }: CustomerResultRowProps) {
  const { t } = useTranslation("adminCustomers");

  return (
    <Link
      to={ROUTES.customerDetail(customer.id)}
      onClick={() => onOpen(customer)}
      className="flex items-center gap-3 rounded-card border border-border bg-surface px-4 py-3 transition-colors hover:bg-inset focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <Avatar name={customer.name} size="md" />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="truncate text-body font-medium text-ink">{customer.name}</span>
          <CustomerFlags flags={customer.flags} variant="list" />
        </div>
        <span className="block truncate text-label text-text-3">{customer.maskedPhone}</span>
      </div>
      <div className="hidden shrink-0 text-right sm:block">
        <span className="block text-label font-medium text-ink">
          {formatMoneyCompact(customer.lifetimeValuePaise)}
        </span>
        <span className="block text-caption text-text-3">
          {t("lookup.bookingsSince", {
            count: customer.totalBookings,
            date: formatDateShort(customer.joinedAt),
          })}
        </span>
      </div>
      <Icon glyph={ChevronRight} size="md" className="shrink-0 text-text-3" />
    </Link>
  );
}
