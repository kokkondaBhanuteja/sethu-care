import { useTranslation } from "@sethu/i18n";

import type { Membership } from "../../queries/subscription.types";

export interface MembershipCardProps {
  /**
   * `null` for a non-member, a lapsed-and-since-cleared subscription, or while the read has not
   * resolved yet — `useSubscription` collapses all three into this one value on purpose. See
   * `queries/CLAUDE.md`. This component's entire job is to do NOTHING when it gets one.
   */
  membership: Membership | null;
}

const BPS_PER_PERCENT = 100;

const VALID_UNTIL_FORMATTER = new Intl.DateTimeFormat("en-IN", {
  // Expiry is by IST calendar date everywhere in this product (`internal/booking/hours.go`,
  // `internal/subscription/expiry.go`) — pinning the timezone here keeps the printed date matching
  // the one ops and the backend already agree on, regardless of the device's own timezone.
  timeZone: "Asia/Kolkata",
  day: "2-digit",
  month: "short",
  year: "numeric",
});

/**
 * Ops grants this, nobody buys it in the app, and nobody who doesn't hold one may ever learn it
 * exists — docs/superpowers/specs/2026-08-01-quiet-subscription-design.md. `membership === null`
 * renders NOTHING: no card, no placeholder shape, no hint that a plan concept exists at all. That
 * single early return is the whole reason this is its own component rather than inline JSX in
 * `AccountBody` — one guarded branch is easier to prove empty than a conditional buried in a longer
 * render.
 *
 * Deliberately does NO date comparison of its own (no "is this expired" check against `Date.now()`).
 * A lapsed subscription is not an error state — the design doc is explicit that the Account screen
 * "states what is true and stops" — so this only ever prints whatever `validUntil` the server sent,
 * with no warning, no "expired" styling, and no nag, even in the fixture case where that date has
 * already passed (see `account.fixtures.ts`'s `lapsedMembership`).
 */
export function MembershipCard({ membership }: MembershipCardProps) {
  const { t } = useTranslation("account");

  if (!membership) return null;

  const discountPercent = membership.discountBps / BPS_PER_PERCENT;
  const validUntilLabel = VALID_UNTIL_FORMATTER.format(membership.validUntil);

  return (
    <div className="flex flex-col gap-1 rounded-card border border-border bg-surface p-4">
      <p className="min-w-0 truncate text-base font-semibold text-ink">{membership.planName}</p>
      <p className="text-sm text-muted">{t("membership.discount", { percent: discountPercent })}</p>
      <p className="text-sm text-muted">{t("membership.validUntil", { date: validUntilLabel })}</p>
    </div>
  );
}
