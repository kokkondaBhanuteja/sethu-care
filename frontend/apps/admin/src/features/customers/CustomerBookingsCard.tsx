import { ChevronRight, ClipboardList } from "lucide-react";
import { Link } from "react-router";
import { useTranslation } from "@sethu/i18n";

import { Icon } from "../../components/ui/Icon";
import { formatDateShort, formatMoney } from "../../lib/format";
import { ROUTES } from "../../routes/routes.constants";
import { CustomerSection } from "./CustomerSection";
import type { CustomerBooking } from "./customers.types";

/** The §6.24 booking history — the recent bookings, each a link into the booking record. */
export function CustomerBookingsCard({ bookings }: { bookings: readonly CustomerBooking[] }) {
  const { t } = useTranslation("adminCustomers");

  return (
    <CustomerSection icon={<ClipboardList />} accent="blue" title={t("bookings.title")}>
      {bookings.length === 0 ? (
        <p className="text-label text-text-3">{t("bookings.empty")}</p>
      ) : (
        <ul className="flex flex-col divide-y divide-border-subtle">
          {bookings.map((booking) => (
            <li key={booking.id}>
              <Link
                to={ROUTES.bookingDetail(booking.id)}
                className="-mx-2 flex items-center gap-3 rounded-lg px-2 py-2 transition-colors hover:bg-inset focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <div className="min-w-0 flex-1">
                  <span className="block truncate text-body text-ink">{booking.service}</span>
                  <span className="block text-caption text-text-3">
                    {booking.reference}
                    {booking.slotAt ? ` · ${formatDateShort(booking.slotAt)}` : ""}
                  </span>
                </div>
                <span className="hidden shrink-0 text-label text-text-3 sm:block">
                  {booking.state}
                </span>
                <span className="shrink-0 text-label font-medium tabular-nums text-ink">
                  {formatMoney(booking.amountPaise)}
                </span>
                <Icon glyph={ChevronRight} size="md" className="shrink-0 text-text-3" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </CustomerSection>
  );
}
