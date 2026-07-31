import { useTranslation } from "@sethu/i18n";

import type { CashDeposit } from "./account.types";

export interface ClearingLogProps {
  deposits: CashDeposit[];
}

/**
 * What has already been handed over — the reason the cash balance is legible despite being
 * read-only (see CashCard.tsx). A technician can point at a row here and prove they already paid a
 * specific amount on a specific day, which "the outstanding number went down" on its own cannot do.
 *
 * THE EMPTY STATE SAYS "No handovers recorded yet" — NOT "no data". A technician glancing at a
 * blank log needs to tell "I genuinely have not cleared anything" from "the screen broke and lost
 * my clearing history" — those are opposite problems, and a generic empty-state sentence would
 * answer neither.
 */
export function ClearingLog({ deposits }: ClearingLogProps) {
  const { t } = useTranslation("provider");

  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-sm font-semibold text-ink">{t("account.clearingLog.title")}</h2>

      {deposits.length === 0 ? (
        <div className="rounded-card border border-border bg-surface p-4 text-center text-sm text-muted">
          {t("account.clearingLog.empty")}
        </div>
      ) : (
        <ul className="flex flex-col gap-2">
          {deposits.map((deposit) => (
            <li
              key={deposit.bookingId}
              className="flex flex-col gap-0.5 rounded-card border border-border bg-surface p-3"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-base font-medium text-ink">{deposit.amountLabel}</span>
                <span className="shrink-0 text-xs text-muted">{deposit.depositedAt}</span>
              </div>
              {/* Absent when the receiver is nobody-on-record OR the technician's own name (see
                  account.api.map.ts's resolveReceiverName) — both render the same way here, since
                  neither answers "who has my money now" any differently from the other. */}
              {deposit.receivedByName ? (
                <span className="text-sm text-muted">
                  {t("account.clearingLog.receivedBy", { name: deposit.receivedByName })}
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
