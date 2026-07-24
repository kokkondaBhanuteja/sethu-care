import { useState } from "react";
import { useTranslation } from "@sethu/i18n";

import { Button } from "../../components/ui/Button";
import { Modal } from "../../components/ui/Modal";
import { SelectInput, type SelectOption } from "../../components/ui/form/SelectInput";
import { TextArea } from "../../components/ui/form/TextArea";
import { TextInput } from "../../components/ui/form/TextInput";
import { formatMoneyWhole } from "../../lib/format";
import {
  CREDIT_REASON_LABEL_KEYS,
  CREDIT_REASONS,
  GOODWILL_CAP_PAISE,
  type CreditReason,
} from "./customers.constants";
import type { GrantCreditInput } from "./customers.types";

export interface GrantCreditDialogProps {
  customerId: string;
  isOpen: boolean;
  isPending: boolean;
  onDismiss: () => void;
  onSubmit: (input: GrantCreditInput) => Promise<boolean>;
}

/** Goodwill credit (§6.24) — high risk, so `useCustomerProfile` steps up before the write. Amounts
 *  above the cap need desktop Super-Admin approval (§6.27), so the field blocks them here. */
export function GrantCreditDialog({
  customerId,
  isOpen,
  isPending,
  onDismiss,
  onSubmit,
}: GrantCreditDialogProps) {
  const { t } = useTranslation("adminCustomers");
  const { t: tShell } = useTranslation("adminShell");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState<CreditReason>(CREDIT_REASONS.goodwill);
  const [note, setNote] = useState("");

  const rupees = Number(amount);
  const amountPaise = Number.isFinite(rupees) && rupees > 0 ? Math.round(rupees * 100) : 0;
  const overCap = amountPaise > GOODWILL_CAP_PAISE;
  const needsNote = reason === CREDIT_REASONS.other;
  const valid = amountPaise > 0 && !overCap && (!needsNote || note.trim().length > 0);

  const reasonOptions: SelectOption[] = Object.values(CREDIT_REASONS).map((value) => ({
    value,
    label: t(CREDIT_REASON_LABEL_KEYS[value]),
  }));

  const reset = () => {
    setAmount("");
    setReason(CREDIT_REASONS.goodwill);
    setNote("");
  };

  const submit = async () => {
    if (!valid) return;
    try {
      const done = await onSubmit({ customerId, amountPaise, reasonCode: reason, note: note.trim() });
      if (done) {
        reset();
        onDismiss();
      }
    } catch {
      // Central mutation-cache toast; keep the form open to retry.
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      title={t("credit.dialogTitle")}
      subtitle={t("credit.dialogSubtitle")}
      onDismiss={onDismiss}
      footer={
        <>
          <Button variant="outline" size="section" onClick={onDismiss}>
            {tShell("actions.cancel")}
          </Button>
          <Button variant="primary" size="section" onClick={submit} disabled={!valid || isPending}>
            {t("credit.grant")}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <TextInput
          label={t("credit.amountLabel")}
          type="number"
          inputMode="decimal"
          value={amount}
          onChange={(event) => setAmount(event.target.value)}
          hint={t("credit.capHint", { cap: formatMoneyWhole(GOODWILL_CAP_PAISE) })}
          {...(overCap
            ? { error: t("credit.overCap", { cap: formatMoneyWhole(GOODWILL_CAP_PAISE) }) }
            : {})}
        />
        <SelectInput
          label={t("credit.reasonLabel")}
          options={reasonOptions}
          value={reason}
          onValueChange={(value) => setReason(value as CreditReason)}
        />
        {needsNote ? (
          <TextArea
            label={t("credit.noteLabel")}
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
