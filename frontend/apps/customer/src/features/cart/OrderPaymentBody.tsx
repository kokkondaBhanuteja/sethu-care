import { useEffect, useRef, useState } from "react";
import { Check, Copy, ExternalLink } from "lucide-react";
import { formatRupeeString } from "@sethu/domain";
import { useTranslation } from "@sethu/i18n";
import { Button, buttonVariants, cn } from "@sethu/ui-web";

import type { OrderPayment } from "./cart.types";

export interface OrderPaymentBodyProps {
  payment: OrderPayment;
  /** True on a touch platform, where a `upi://` link can actually resolve to an app — see
   *  ../payment/PaymentBody.tsx's identical flag. */
  canOpenUpi: boolean;
}

/**
 * How to pay for a placed product order — the appliance-store counterpart of
 * ../payment/PaymentBody.tsx, kept as its own small component rather than shared (see
 * ../cart/CLAUDE.md for why): the two screens' data shapes differ (OrderResponse's nested
 * `payment` vs. a top-level PaymentResponse) and so does the copy (an order vs. a booking).
 *
 * ONE GENUINE DIFFERENCE FROM PaymentBody: an order's `paymentLink` is a `upi://` intent ONLY when
 * Razorpay is not configured — internal/httpapi's OrderHandler otherwise returns a hosted
 * `https://` Razorpay link, which (unlike `upi://`) opens perfectly well on desktop web. So the
 * link button is gated on `canOpenUpi` only for the `upi://` case; an `https://` link is always
 * offered, in a new tab.
 */
export function OrderPaymentBody({ payment, canOpenUpi }: OrderPaymentBodyProps) {
  const { t } = useTranslation("cart");
  const [copied, setCopied] = useState(false);
  // Tracks the pending "revert to Copy" timer so it can be cleared on unmount — a customer who
  // copies the reference and immediately taps Pay (navigating away) must not have setCopied fire
  // on a component that is no longer mounted.
  const revertTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    return () => {
      if (revertTimeoutRef.current) clearTimeout(revertTimeoutRef.current);
    };
  }, []);

  const isUpiLink = payment.paymentLink.startsWith("upi://");
  const canOpenLink = payment.paymentLink.length > 0 && (!isUpiLink || canOpenUpi);

  async function copyReference() {
    try {
      await navigator.clipboard.writeText(payment.reference);
      setCopied(true);
      if (revertTimeoutRef.current) clearTimeout(revertTimeoutRef.current);
      revertTimeoutRef.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard access can be refused — the reference is already on screen and selectable, same
      // tolerance PaymentBody applies.
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-4 p-4">
      <section className="flex flex-col items-center gap-1 rounded-card border border-border bg-surface p-6">
        <p className="text-sm text-muted">{t("payment.amountDue")}</p>
        <p className="text-2xl font-semibold text-ink">{formatRupeeString(payment.amount)}</p>
        <p className="text-sm text-muted">
          {payment.isPaid ? t("payment.statusPaid") : t("payment.statusPending")}
        </p>
      </section>

      <section className="flex flex-col gap-2 rounded-card border border-border bg-surface p-4">
        <p className="text-sm text-muted">{t("payment.reference")}</p>
        <p className="font-mono text-base break-all text-ink select-all">{payment.reference}</p>
        <Button variant="outline" onClick={() => void copyReference()} className="mt-1 h-12 gap-2">
          {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
          {copied ? t("payment.copied") : t("payment.copyReference")}
        </Button>
      </section>

      {canOpenLink ? (
        <a
          href={payment.paymentLink}
          target={isUpiLink ? undefined : "_blank"}
          rel={isUpiLink ? undefined : "noreferrer"}
          className={cn(buttonVariants(), "h-12 w-full gap-2")}
        >
          <ExternalLink aria-hidden="true" />
          {t("payment.pay")}
        </a>
      ) : payment.isPaid ? null : (
        <p className="text-center text-sm text-muted">{t("payment.desktopHint")}</p>
      )}
    </div>
  );
}
