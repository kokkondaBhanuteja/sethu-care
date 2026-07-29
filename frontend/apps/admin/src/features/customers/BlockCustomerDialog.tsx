import { useState } from "react";
import { ShieldAlert } from "lucide-react";
import { useTranslation } from "@sethu/i18n";

import { Banner } from "../../components/ui/Banner";
import { Button } from "../../components/ui/Button";
import { Modal } from "../../components/ui/Modal";
import { SelectInput, type SelectOption } from "../../components/ui/form/SelectInput";
import { TextArea } from "../../components/ui/form/TextArea";
import { BLOCK_REASON_LABEL_KEYS, BLOCK_REASONS, type BlockReason } from "./customers.constants";
import type { BlockCustomerInput } from "./customers.types";

export interface BlockCustomerDialogProps {
  customerId: string;
  isOpen: boolean;
  isPending: boolean;
  onDismiss: () => void;
  /** The version travels with the loaded profile, not through this dialog — see useCustomerProfile. */
  onSubmit: (input: Omit<BlockCustomerInput, "version">) => Promise<boolean>;
}

/** Block a customer (§6.24) — high risk, step-up + reason (via `useCustomerProfile`). The dialog
 *  states the consequences up front: new bookings stop, active ones are untouched, the customer is
 *  notified by SMS, and unblocking is a desktop action. */
export function BlockCustomerDialog({
  customerId,
  isOpen,
  isPending,
  onDismiss,
  onSubmit,
}: BlockCustomerDialogProps) {
  const { t } = useTranslation("adminCustomers");
  const { t: tShell } = useTranslation("adminShell");
  const [reason, setReason] = useState<BlockReason>(BLOCK_REASONS.fraud);
  const [note, setNote] = useState("");

  const needsNote = reason === BLOCK_REASONS.other;
  const valid = !needsNote || note.trim().length > 0;

  const reasonOptions: SelectOption[] = Object.values(BLOCK_REASONS).map((value) => ({
    value,
    label: t(BLOCK_REASON_LABEL_KEYS[value]),
  }));

  const submit = async () => {
    if (!valid) return;
    try {
      const done = await onSubmit({ customerId, reasonCode: reason, note: note.trim() });
      if (done) {
        setNote("");
        onDismiss();
      }
    } catch {
      // Central mutation-cache toast; keep the form open to retry.
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      title={t("block.dialogTitle")}
      subtitle={t("block.dialogSubtitle")}
      onDismiss={onDismiss}
      footer={
        <>
          <Button variant="outline" size="section" onClick={onDismiss}>
            {tShell("actions.cancel")}
          </Button>
          <Button variant="danger" size="section" onClick={submit} disabled={!valid || isPending}>
            {t("block.confirm")}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Banner tone="warning" icon={ShieldAlert} title={t("block.warning")} />
        <SelectInput
          label={t("block.reasonLabel")}
          options={reasonOptions}
          value={reason}
          onValueChange={(value) => setReason(value as BlockReason)}
        />
        {needsNote ? (
          <TextArea
            label={t("block.noteLabel")}
            value={note}
            onChange={(event) => setNote(event.target.value)}
            maxLength={300}
            valueLength={note.length}
          />
        ) : null}
      </div>
    </Modal>
  );
}
