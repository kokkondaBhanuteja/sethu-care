import { useState } from "react";
import { useTranslation } from "@sethu/i18n";

import { Button } from "../../components/ui/Button";
import { Modal } from "../../components/ui/Modal";
import { TextArea } from "../../components/ui/form/TextArea";

export interface AddNoteDialogProps {
  isOpen: boolean;
  isPending: boolean;
  onDismiss: () => void;
  onSubmit: (text: string) => Promise<void>;
}

const NOTE_MAX = 500;

/** An internal note — visible to admins only (§6.24). Low risk, no step-up: it records context for
 *  the next support conversation, it does not touch the customer. */
export function AddNoteDialog({ isOpen, isPending, onDismiss, onSubmit }: AddNoteDialogProps) {
  const { t } = useTranslation("adminCustomers");
  const { t: tShell } = useTranslation("adminShell");
  const [text, setText] = useState("");
  const trimmed = text.trim();

  const submit = async () => {
    if (trimmed.length === 0) return;
    try {
      await onSubmit(trimmed);
      setText("");
      onDismiss();
    } catch {
      // The failure toast is raised centrally by the mutation cache; keep the draft on screen.
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      title={t("notes.dialogTitle")}
      subtitle={t("notes.dialogSubtitle")}
      onDismiss={onDismiss}
      footer={
        <>
          <Button variant="outline" size="section" onClick={onDismiss}>
            {tShell("actions.cancel")}
          </Button>
          <Button
            variant="primary"
            size="section"
            onClick={submit}
            disabled={trimmed.length === 0 || isPending}
          >
            {t("notes.save")}
          </Button>
        </>
      }
    >
      <TextArea
        label={t("notes.label")}
        value={text}
        onChange={(event) => setText(event.target.value.slice(0, NOTE_MAX))}
        maxLength={NOTE_MAX}
        valueLength={text.length}
      />
    </Modal>
  );
}
