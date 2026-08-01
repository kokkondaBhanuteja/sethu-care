import { Ban, MessageSquare, Phone } from "lucide-react";
import { useTranslation } from "@sethu/i18n";

import { Button } from "../../components/ui/Button";
import { showToast } from "../../lib/toast/toastStore";
import { CUSTOMER_STATUSES, type CustomerProfile } from "./customers.types";

export interface CustomerActionBarProps {
  profile: CustomerProfile;
  onBlock: () => void;
}

/**
 * The §6.24 actions. Call and Message are one-tap masked contact (the native/telephony bridge lands
 * with Capacitor — until then they confirm the intent); Block opens its flow. Block is hidden once
 * the customer is already blocked — unblocking is a desktop action (§6.24), so mobile never offers
 * a toggle it cannot honour.
 *
 * Add note and Grant credit are NOT offered: `/ops/customers*` carries no such mutation and nothing
 * stores a note or a goodwill balance, so both buttons could only ever report a success the system
 * did not perform. Grant/Revoke for the quiet subscription live on `SubscriptionCard` instead of
 * here — they act on a specific plan, not the customer as a whole, so they sit beside the record
 * they change rather than in this top-of-profile bar.
 */
export function CustomerActionBar({ profile, onBlock }: CustomerActionBarProps) {
  const { t } = useTranslation("adminCustomers");
  const isBlocked = profile.status === CUSTOMER_STATUSES.blocked;

  return (
    <div className="flex flex-wrap gap-2">
      <Button
        variant="outline"
        size="section"
        iconStart={Phone}
        onClick={() => showToast({ message: t("actions.calling", { name: profile.name }) })}
      >
        {t("actions.call")}
      </Button>
      <Button
        variant="outline"
        size="section"
        iconStart={MessageSquare}
        onClick={() => showToast({ message: t("actions.messaging", { name: profile.name }) })}
      >
        {t("actions.message")}
      </Button>
      {isBlocked ? null : (
        <Button variant="danger" size="section" iconStart={Ban} onClick={onBlock}>
          {t("actions.block")}
        </Button>
      )}
    </div>
  );
}
