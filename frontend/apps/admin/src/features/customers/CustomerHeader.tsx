import { useState } from "react";
import { Mail, Phone } from "lucide-react";
import { useTranslation } from "@sethu/i18n";

import { Avatar } from "../../components/ui/Avatar";
import { Icon } from "../../components/ui/Icon";
import { Pill } from "../../components/ui/Pill";
import { formatDate } from "../../lib/format";
import { CustomerFlags } from "./CustomerFlags";
import { maskPhone } from "./customers.fixtures";
import { CUSTOMER_STATUSES, type CustomerProfile } from "./customers.types";

/**
 * The §6.24 header: identity, the phone MASKED until revealed on demand (§6.24 privacy), email,
 * joined date, standing status and every flag. Reveal is a deliberate tap, not the default — a
 * support screen left open on a desk should not display a full number.
 */
export function CustomerHeader({ profile }: { profile: CustomerProfile }) {
  const { t } = useTranslation("adminCustomers");
  const [revealed, setRevealed] = useState(false);
  const isBlocked = profile.status === CUSTOMER_STATUSES.blocked;

  return (
    <div className="flex items-start gap-4">
      <Avatar name={profile.name} size="lg" brand={!isBlocked} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-title font-semibold text-ink">{profile.name}</h1>
          <Pill tone={isBlocked ? "danger" : "success"}>
            {isBlocked ? t("status.blocked") : t("status.active")}
          </Pill>
        </div>

        <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-label text-text-3">
          <span className="inline-flex items-center gap-1">
            <Icon glyph={Phone} size="sm" />
            <span className="tabular-nums">{revealed ? profile.phone : maskPhone(profile.phone)}</span>
            <button
              type="button"
              onClick={() => setRevealed((value) => !value)}
              className="ml-1 rounded text-link hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {revealed ? t("header.hide") : t("header.reveal")}
            </button>
          </span>
          <span className="inline-flex items-center gap-1">
            <Icon glyph={Mail} size="sm" />
            <span className="truncate">{profile.email}</span>
          </span>
          <span>{t("header.joined", { date: formatDate(profile.joinedAt) })}</span>
        </div>

        <div className="mt-2">
          <CustomerFlags flags={profile.flags} />
        </div>
      </div>
    </div>
  );
}
