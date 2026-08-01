import { useState } from "react";
import { useTranslation } from "@sethu/i18n";

import { Button } from "../../components/ui/Button";
import { Modal } from "../../components/ui/Modal";
import { SelectInput, type SelectOption } from "../../components/ui/form/SelectInput";
import { TextArea } from "../../components/ui/form/TextArea";
import { formatPercent } from "../../lib/format";
import type { GrantSubscriptionInput, SubscriptionPlan } from "./customers.types";

export interface GrantSubscriptionDialogProps {
  isOpen: boolean;
  isPending: boolean;
  plans: readonly SubscriptionPlan[];
  onDismiss: () => void;
  onSubmit: (input: Omit<GrantSubscriptionInput, "customerId">) => Promise<boolean>;
}

/**
 * Grant a customer a plan from the catalogue (§ the quiet subscription) — the instrument ops
 * closes a hostel-owner or PG-operator deal with. No free-text rate: the picker is the small,
 * curated catalogue GET /ops/subscription-plans serves, so nobody invents thirty-seven discount
 * rates. Note is optional context for the deal, not a required reason — unlike Revoke, a grant is
 * additive and reversible by revoking.
 */
export function GrantSubscriptionDialog({
  isOpen,
  isPending,
  plans,
  onDismiss,
  onSubmit,
}: GrantSubscriptionDialogProps) {
  const { t } = useTranslation("adminCustomers");
  const { t: tShell } = useTranslation("adminShell");
  const [planId, setPlanId] = useState("");
  const [note, setNote] = useState("");

  const planOptions: SelectOption[] = plans.map((plan) => ({
    value: plan.id,
    label: `${plan.name} — ${formatPercent(plan.discountBps / 10_000)}, ${plan.durationDays}d`,
  }));

  const submit = async () => {
    if (!planId) return;
    try {
      const done = await onSubmit({ planId, note: note.trim() });
      if (done) {
        setPlanId("");
        setNote("");
        onDismiss();
      }
    } catch {
      // Central mutation-cache toast (e.g. the translated "already has an active plan" 409);
      // keep the form open to retry.
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      title={t("subscription.grantDialogTitle")}
      subtitle={t("subscription.grantDialogSubtitle")}
      onDismiss={onDismiss}
      footer={
        <>
          <Button variant="outline" size="section" onClick={onDismiss}>
            {tShell("actions.cancel")}
          </Button>
          <Button variant="primary" size="section" onClick={submit} disabled={!planId || isPending}>
            {t("subscription.grantConfirm")}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <SelectInput
          label={t("subscription.planLabel")}
          placeholder={t("subscription.planPlaceholder")}
          options={planOptions}
          value={planId}
          onValueChange={setPlanId}
          required
        />
        <TextArea
          label={t("subscription.grantNoteLabel")}
          value={note}
          onChange={(event) => setNote(event.target.value)}
          maxLength={300}
          valueLength={note.length}
        />
      </div>
    </Modal>
  );
}
