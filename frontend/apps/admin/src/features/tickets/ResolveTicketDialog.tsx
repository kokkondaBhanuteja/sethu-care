import { useState } from "react";
import { useTranslation } from "@sethu/i18n";

import { Button } from "../../components/ui/Button";
import { Modal } from "../../components/ui/Modal";
import { SelectInput, type SelectOption } from "../../components/ui/form/SelectInput";
import { RESOLUTION_REASONS, type ResolutionReason } from "./tickets.types";

const REASON_LABEL_KEYS: Record<ResolutionReason, string> = {
  [RESOLUTION_REASONS.resolved]: "resolve.reasonResolved",
  [RESOLUTION_REASONS.duplicate]: "resolve.reasonDuplicate",
  [RESOLUTION_REASONS.noResponse]: "resolve.reasonNoResponse",
  [RESOLUTION_REASONS.notAnIssue]: "resolve.reasonNotAnIssue",
  [RESOLUTION_REASONS.refunded]: "resolve.reasonRefunded",
};

export interface ResolveTicketDialogProps {
  isOpen: boolean;
  isPending: boolean;
  onDismiss: () => void;
  onConfirm: (reasonCode: ResolutionReason) => Promise<void>;
}

/** Resolving requires a reason code (§6.26). The code is what the audit trail and the resolution
 *  metric read, so it is mandatory, not free text. */
export function ResolveTicketDialog({
  isOpen,
  isPending,
  onDismiss,
  onConfirm,
}: ResolveTicketDialogProps) {
  const { t } = useTranslation("adminTickets");
  const { t: tShell } = useTranslation("adminShell");
  const [reason, setReason] = useState<ResolutionReason>(RESOLUTION_REASONS.resolved);

  const options: SelectOption[] = Object.values(RESOLUTION_REASONS).map((value) => ({
    value,
    label: t(REASON_LABEL_KEYS[value]),
  }));

  const confirm = async () => {
    try {
      await onConfirm(reason);
    } catch {
      // Central mutation-cache toast.
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      title={t("resolve.dialogTitle")}
      subtitle={t("resolve.dialogSubtitle")}
      onDismiss={onDismiss}
      footer={
        <>
          <Button variant="outline" size="section" onClick={onDismiss}>
            {tShell("actions.cancel")}
          </Button>
          <Button variant="primary" size="section" onClick={confirm} disabled={isPending}>
            {t("actions.resolve")}
          </Button>
        </>
      }
    >
      <SelectInput
        label={t("resolve.reasonLabel")}
        options={options}
        value={reason}
        onValueChange={(value) => setReason(value as ResolutionReason)}
      />
    </Modal>
  );
}
