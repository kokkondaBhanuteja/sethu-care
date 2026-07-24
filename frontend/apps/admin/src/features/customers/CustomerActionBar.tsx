import { Ban, Gift, MessageSquare, Phone, StickyNote } from "lucide-react";
import { useTranslation } from "@sethu/i18n";

import { Button } from "../../components/ui/Button";
import { showToast } from "../../lib/toast/toastStore";
import { CUSTOMER_STATUSES, type CustomerProfile } from "./customers.types";

export interface CustomerActionBarProps {
  profile: CustomerProfile;
  onAddNote: () => void;
  onGrantCredit: () => void;
  onBlock: () => void;
}

/**
 * The §6.24 actions. Call and Message are one-tap masked contact (the native/telephony bridge lands
 * with Capacitor — until then they confirm the intent); Add note, Grant credit and Block open their
 * flows. Block is hidden once the customer is already blocked — unblocking is a desktop action
 * (§6.24), so mobile never offers a toggle it cannot honour.
 */
export function CustomerActionBar({
  profile,
  onAddNote,
  onGrantCredit,
  onBlock,
}: CustomerActionBarProps) {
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
      <Button variant="outline" size="section" iconStart={StickyNote} onClick={onAddNote}>
        {t("actions.addNote")}
      </Button>
      <Button variant="outline" size="section" iconStart={Gift} onClick={onGrantCredit}>
        {t("actions.grantCredit")}
      </Button>
      {isBlocked ? null : (
        <Button variant="danger" size="section" iconStart={Ban} onClick={onBlock}>
          {t("actions.block")}
        </Button>
      )}
    </div>
  );
}
