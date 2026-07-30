import { useState } from "react";
import { Check, Copy, ExternalLink } from "lucide-react";
import { useTranslation } from "@sethu/i18n";
import { Button, buttonVariants, cn } from "@sethu/ui-web";

export interface PaymentDetails {
  /**
   * A pre-formatted money STRING from the server — the one money field in the contract that is not
   * paise. Rendered verbatim: parsing a formatted string in order to reformat it is how a currency
   * symbol gets doubled or a rounding rule quietly changes between screens.
   */
  amount: string;
  reference: string;
  isPaid: boolean;
  /** A `upi://` intent. Opens a UPI app on a phone and does NOTHING on desktop. */
  upiLink: string;
}

export interface PaymentBodyProps {
  payment: PaymentDetails;
  /** True on a touch platform, where a `upi://` link can actually resolve to an app. */
  canOpenUpi: boolean;
}

/**
 * How to pay for a completed booking.
 *
 * TWO THINGS THIS SCREEN CANNOT DO, handled honestly rather than faked.
 *
 * There is no QR renderer in the app, so the UPI intent is a LINK rather than a scannable code. An
 * approximation of a QR would be worse than none: a code that fails to scan reads as the payment itself
 * being broken.
 *
 * `upi://` resolves to nothing on desktop web. A Pay button there is a control that silently does
 * nothing, so the reference-copy path is the primary affordance everywhere and the UPI button appears
 * only where it can work — with a line explaining what to do instead.
 */
export function PaymentBody({ payment, canOpenUpi }: PaymentBodyProps) {
  const { t } = useTranslation("booking");
  const [copied, setCopied] = useState(false);

  async function copyReference() {
    try {
      await navigator.clipboard.writeText(payment.reference);
      setCopied(true);
      // Reverts, so the affordance is obviously available again — a permanently ticked button looks spent.
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard access can be refused (insecure context, denied permission). The reference is already
      // on screen and selectable, so the customer is no worse off than before they tapped, and an error
      // about a copy button would be noise.
    }
  }

  return (
    <div className="flex flex-col gap-4 p-4">
      <section className="flex flex-col items-center gap-1 rounded-card border border-border bg-surface p-6">
        <p className="text-sm text-muted">{t("payment.amountDue")}</p>
        <p className="text-2xl font-semibold text-ink">{payment.amount}</p>
        <p className="text-sm text-muted">
          {payment.isPaid ? t("payment.statusPaid") : t("payment.statusPending")}
        </p>
      </section>

      <section className="flex flex-col gap-2 rounded-card border border-border bg-surface p-4">
        <p className="text-sm text-muted">{t("payment.reference")}</p>
        {/* Selectable and monospaced: someone reading this into a banking app, or aloud on the phone,
            needs the characters to be unambiguous. */}
        <p className="font-mono text-base break-all text-ink select-all">{payment.reference}</p>

        <Button variant="outline" onClick={() => void copyReference()} className="mt-1 h-12 gap-2">
          {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
          {copied ? t("payment.copied") : t("payment.copyReference")}
        </Button>
      </section>

      {canOpenUpi && payment.upiLink ? (
        // An anchor, not a Button with a click handler: this navigates to a `upi://` scheme, and Button
        // has no `asChild`. buttonVariants is exported for exactly this — extend without forking.
        <a href={payment.upiLink} className={cn(buttonVariants(), "h-12 w-full gap-2")}>
          <ExternalLink aria-hidden="true" />
          {t("payment.payWithUpi")}
        </a>
      ) : (
        <p className="text-center text-sm text-muted">{t("payment.desktopHint")}</p>
      )}
    </div>
  );
}
