import { useState } from "react";
import { ShieldAlert } from "lucide-react";
import { useTranslation } from "@sethu/i18n";

import { Banner } from "../../components/ui/Banner";
import { Button } from "../../components/ui/Button";
import { Modal } from "../../components/ui/Modal";
import { TextArea } from "../../components/ui/form/TextArea";
import { SUBSCRIPTION_REVOKE_NOTE_MIN_LENGTH } from "./customers.constants";
import type { RevokeSubscriptionInput } from "./customers.types";

export interface RevokeSubscriptionDialogProps {
  isOpen: boolean;
  isPending: boolean;
  onDismiss: () => void;
  /** The version travels with the loaded profile, not through this dialog — see
   *  useCustomerProfile. */
  onSubmit: (input: Omit<RevokeSubscriptionInput, "customerId" | "version">) => Promise<boolean>;
}

/**
 * Revoke a customer's plan — destructive to a commercial arrangement, so this is a DELIBERATE
 * action, not a stray click: a warning banner, a required substantive note (mirroring
 * providerops' rejection-note floor), and step-up verification (wired by the caller via
 * `useCustomerProfile`'s `revokeStepUp`). There is no undo window — re-granting is itself a
 * deliberate act, not an "oops" recovery.
 */
export function RevokeSubscriptionDialog({
  isOpen,
  isPending,
  onDismiss,
  onSubmit,
}: RevokeSubscriptionDialogProps) {
  const { t } = useTranslation("adminCustomers");
  const { t: tShell } = useTranslation("adminShell");
  const [note, setNote] = useState("");

  const valid = note.trim().length >= SUBSCRIPTION_REVOKE_NOTE_MIN_LENGTH;

  const submit = async () => {
    if (!valid) return;
    try {
      const done = await onSubmit({ note: note.trim() });
      if (done) {
        setNote("");
        onDismiss();
      }
    } catch {
      // Central mutation-cache toast (e.g. the 409 VERSION_CONFLICT); keep the form open to retry.
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      title={t("subscription.revokeDialogTitle")}
      subtitle={t("subscription.revokeDialogSubtitle")}
      onDismiss={onDismiss}
      footer={
        <>
          <Button variant="outline" size="section" onClick={onDismiss}>
            {tShell("actions.cancel")}
          </Button>
          <Button variant="danger" size="section" onClick={submit} disabled={!valid || isPending}>
            {t("subscription.revokeConfirm")}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Banner tone="warning" icon={ShieldAlert} title={t("subscription.revokeWarning")} />
        <TextArea
          label={t("subscription.revokeNoteLabel")}
          value={note}
          onChange={(event) => setNote(event.target.value)}
          maxLength={300}
          valueLength={note.length}
          required
        />
      </div>
    </Modal>
  );
}
