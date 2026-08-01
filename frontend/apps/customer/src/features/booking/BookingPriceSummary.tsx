import { formatPaise } from "@sethu/domain";
import { useTranslation } from "@sethu/i18n";

export interface BookingPriceSummaryProps {
  /** The variant's undiscounted (list) price. Equal to `totalPaise` for a non-member — see below. */
  listPaise: number;
  /** What the customer actually pays. Only ever less than `listPaise` for an active member. */
  totalPaise: number;
}

/**
 * The one place in this app a customer ever sees a struck-through list price — CHECKOUT ONLY, per
 * the quiet subscription design (docs/superpowers/specs/2026-08-01-quiet-subscription-design.md).
 *
 * The two amounts are compared BY VALUE (`totalPaise < listPaise`), never by a separate "is this
 * customer a member" flag passed in from outside. That is deliberate: a non-member's `totalPaise`
 * and `listPaise` are always numerically equal (see `ConfirmScreen.tsx`'s own comment on how they're
 * computed), so this renders the exact same single bold total it always has — no second element
 * exists in the tree for a non-member to ever observe, not merely one that's visually hidden.
 */
export function BookingPriceSummary({ listPaise, totalPaise }: BookingPriceSummaryProps) {
  const { t } = useTranslation("booking");
  const hasDiscount = totalPaise < listPaise;

  return (
    <div className="flex items-start justify-between gap-4 rounded-card border border-border bg-surface p-4">
      <span className="text-sm text-muted">{t("book.totalLabel")}</span>
      {hasDiscount ? (
        <span
          className="flex flex-col items-end gap-0.5 text-right"
          aria-label={`${t("book.listPrice")} ${formatPaise(listPaise)}. ${t("book.totalLabel")} ${formatPaise(totalPaise)}.`}
        >
          <span aria-hidden="true" className="text-sm text-faint line-through">
            {formatPaise(listPaise)}
          </span>
          <span aria-hidden="true" className="text-base font-semibold text-ink">
            {formatPaise(totalPaise)}
          </span>
        </span>
      ) : (
        <span className="text-base font-semibold text-ink">{formatPaise(totalPaise)}</span>
      )}
    </div>
  );
}
