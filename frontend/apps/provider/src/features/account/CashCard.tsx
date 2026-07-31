import { useTranslation } from "@sethu/i18n";

export interface CashCardProps {
  outstandingLabel: string;
  collectedLabel: string;
  depositedLabel: string;
}

/**
 * The technician's cash position — READ ONLY, on purpose. There is no deposit action here.
 *
 * Clearing a balance goes through the admin's deposit-on-behalf path (`POST
 * /ops/bookings/{id}/cash-deposit`), never through this screen, so every clearing has an
 * accountable second party — an admin who was actually handed the cash and logged it. A "Deposit"
 * button here would let a technician mark their own outstanding balance cleared with nobody else
 * vouching for it, which defeats the entire point of routing clearings through ops. The missing
 * button is deliberate, not an unfinished feature — see ClearingLog.tsx for how the balance still
 * stays legible despite being read-only.
 */
export function CashCard({ outstandingLabel, collectedLabel, depositedLabel }: CashCardProps) {
  const { t } = useTranslation("provider");

  return (
    <section className="flex flex-col gap-3 rounded-card border border-border bg-surface p-4">
      <h2 className="text-sm font-semibold text-ink">{t("account.cash.title")}</h2>

      <div className="flex items-baseline justify-between">
        <span className="text-sm text-muted">{t("account.cash.outstanding")}</span>
        <span className="text-lg font-semibold text-ink">{outstandingLabel}</span>
      </div>

      <div className="flex items-center justify-between text-sm text-muted">
        <span>{t("account.cash.collected")}</span>
        <span>{collectedLabel}</span>
      </div>

      <div className="flex items-center justify-between text-sm text-muted">
        <span>{t("account.cash.deposited")}</span>
        <span>{depositedLabel}</span>
      </div>
    </section>
  );
}
