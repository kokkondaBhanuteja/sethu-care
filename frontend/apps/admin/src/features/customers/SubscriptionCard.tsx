import { BadgePercent } from "lucide-react";
import { useTranslation } from "@sethu/i18n";

import { Button } from "../../components/ui/Button";
import { Pill } from "../../components/ui/Pill";
import { formatDate, formatPercent } from "../../lib/format";
import { CustomerSection } from "./CustomerSection";
import type { CustomerSubscription } from "./customers.types";

export interface SubscriptionCardProps {
  subscription: CustomerSubscription;
  onGrant: () => void;
  onRevoke: () => void;
}

/**
 * The quiet subscription's card (docs/superpowers/specs/2026-08-01-quiet-subscription-design.md)
 * — granted by ops, never bought in the app, and surfaced nowhere else in this console. Lives on
 * the existing customer profile rather than a new page: it is one more fact about this customer,
 * read and acted on from the record ops already opens for every other decision.
 *
 * `hasSubscription` and `isCurrentlyActive` are deliberately different facts: a plan that has
 * lapsed past its valid-until date but was never explicitly revoked still counts as "held" (the
 * server's partial unique index blocks a new grant until it is revoked), so Revoke stays offered
 * on a lapsed row and Grant does not reappear until it is.
 */
export function SubscriptionCard({ subscription, onGrant, onRevoke }: SubscriptionCardProps) {
  const { t } = useTranslation("adminCustomers");

  if (!subscription.hasSubscription) {
    return (
      <CustomerSection icon={<BadgePercent />} accent="purple" title={t("subscription.title")}>
        <p className="text-label text-text-3">{t("subscription.noneBody")}</p>
        <Button variant="outline" size="section" className="mt-3" onClick={onGrant}>
          {t("subscription.grant")}
        </Button>
      </CustomerSection>
    );
  }

  const discountBps = subscription.discountBps ?? 0;

  return (
    <CustomerSection icon={<BadgePercent />} accent="purple" title={t("subscription.title")}>
      <div className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-label font-medium text-ink">{subscription.planName}</span>
          <Pill tone={subscription.isCurrentlyActive ? "success" : "warning"}>
            {t(
              subscription.isCurrentlyActive
                ? "subscription.statusActive"
                : "subscription.statusLapsed",
            )}
          </Pill>
        </div>
        <dl className="grid grid-cols-2 gap-2 text-caption text-text-3">
          <div>
            <dt>{t("subscription.discountLabel")}</dt>
            <dd className="text-label font-medium text-ink">
              {formatPercent(discountBps / 10_000)}
            </dd>
          </div>
          <div>
            <dt>{t("subscription.validUntilLabel")}</dt>
            <dd className="text-label font-medium text-ink">
              {subscription.endsAt ? formatDate(subscription.endsAt) : "—"}
            </dd>
          </div>
        </dl>
        {subscription.note ? <p className="text-caption text-text-3">{subscription.note}</p> : null}
        <Button variant="outlineDanger" size="section" onClick={onRevoke}>
          {t("subscription.revoke")}
        </Button>
      </div>
    </CustomerSection>
  );
}
