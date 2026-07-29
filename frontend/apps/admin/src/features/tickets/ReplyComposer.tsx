import { useState } from "react";
import { CircleCheck, RotateCcw, Send } from "lucide-react";
import { useTranslation } from "@sethu/i18n";

import { cx } from "../../lib/cx";
import { Button } from "../../components/ui/Button";
import { Switch } from "../../components/ui/form/Switch";
import { TextArea } from "../../components/ui/form/TextArea";
import { CANNED_RESPONSES } from "./tickets.constants";

export interface ReplyComposerProps {
  resolved: boolean;
  isSending: boolean;
  onSend: (text: string, internal: boolean) => Promise<void>;
  onResolve: () => void;
  onReopen: () => void;
}

/**
 * The §6.26 composer: canned templates that insert and are edited before sending, the reply/note
 * toggle, and Resolve. An internal note recolours the whole composer amber and relabels the send
 * button, so the "am I about to message the customer?" answer is unmistakable. A resolved ticket
 * collapses this to a single Reopen affordance.
 */
export function ReplyComposer({
  resolved,
  isSending,
  onSend,
  onResolve,
  onReopen,
}: ReplyComposerProps) {
  const { t } = useTranslation("adminTickets");
  const [text, setText] = useState("");
  const [internal, setInternal] = useState(false);
  const trimmed = text.trim();

  if (resolved) {
    return (
      <div className="flex items-center justify-between gap-3 rounded-card border border-border bg-surface p-4">
        <span className="text-label text-text-3">{t("composer.resolvedNote")}</span>
        <Button variant="outline" size="section" iconStart={RotateCcw} onClick={onReopen}>
          {t("actions.reopen")}
        </Button>
      </div>
    );
  }

  const insert = (value: string) =>
    setText((previous) => (previous.trim() ? `${previous}\n${value}` : value));

  const send = async () => {
    if (trimmed.length === 0) return;
    try {
      await onSend(trimmed, internal);
      setText("");
      setInternal(false);
    } catch {
      // Central mutation-cache toast; keep the draft so it can be retried.
    }
  };

  return (
    <div
      className={cx(
        "flex flex-col gap-3 rounded-card border p-3",
        internal ? "border-warning-border bg-tint-amber-bg" : "border-border bg-surface",
      )}
    >
      <div className="flex flex-wrap gap-1.5">
        {CANNED_RESPONSES.map((canned) => (
          <button
            key={canned.id}
            type="button"
            onClick={() => insert(t(canned.textKey))}
            className="rounded-full border border-border bg-inset px-2.5 py-1 text-caption text-text-2 transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {t(canned.labelKey)}
          </button>
        ))}
      </div>

      <TextArea
        label={internal ? t("composer.internalLabel") : t("composer.label")}
        value={text}
        onChange={(event) => setText(event.target.value)}
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Switch
          checked={internal}
          onCheckedChange={setInternal}
          label={t("composer.internalToggle")}
        />
        <div className="flex items-center gap-2">
          <Button variant="outline" size="section" iconStart={CircleCheck} onClick={onResolve}>
            {t("actions.resolve")}
          </Button>
          <Button
            variant="primary"
            size="section"
            iconStart={Send}
            onClick={send}
            disabled={trimmed.length === 0 || isSending}
          >
            {internal ? t("actions.addNote") : t("actions.reply")}
          </Button>
        </div>
      </div>
    </div>
  );
}
