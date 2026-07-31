import { AlertTriangle, ChevronRight, Globe, LogOut } from "lucide-react";
import type { SupportedLanguage } from "@sethu/i18n";
import { useTranslation } from "@sethu/i18n";
import { Button, cn } from "@sethu/ui-web";

import type { TechnicianStanding } from "../../lib/technicianStanding";
import { CashCard } from "./CashCard";
import { ClearingLog } from "./ClearingLog";
import { LANGUAGE_NAMES } from "./account.constants";
import type { CashPosition } from "./account.types";

export interface AccountBodyProps {
  standing: TechnicianStanding;
  cash: CashPosition;
  language: SupportedLanguage;
  onOpenLanguage: () => void;
  onSignOut: () => void;
  /** A sign-out is in flight — disables the button so a double-tap cannot fire it twice. */
  isSigningOut: boolean;
  /** Build stamp, shown quietly at the bottom so a support call can ask for it. */
  versionLabel: string;
}

/**
 * The account screen's body — PROPS ONLY. No fetching, no stores, no router.
 *
 * `standing` comes from `features/availability/useAvailability.ts` (GET /me/profile, Task 10) via
 * `pages/AccountPage.tsx` — this feature does not add a second query for the same data (see
 * useAccount.ts's own comment). `pages/AccountPage.tsx` is also where the availability switch itself
 * lives (in the today screen's app bar); this screen only reads standing to decide whether to show
 * the banner below, it does not offer a way to change it.
 */
export function AccountBody({
  standing,
  cash,
  language,
  onOpenLanguage,
  onSignOut,
  isSigningOut,
  versionLabel,
}: AccountBodyProps) {
  const { t } = useTranslation("provider");
  const { t: tCommon } = useTranslation("common");

  return (
    <div className="flex flex-col gap-4 p-4">
      <StandingBanner standing={standing} />

      <CashCard
        outstandingLabel={cash.outstandingLabel}
        collectedLabel={cash.collectedLabel}
        depositedLabel={cash.depositedLabel}
      />

      <ClearingLog deposits={cash.deposits} />

      <ul className="overflow-hidden rounded-card border border-border bg-surface">
        <li>
          <button
            type="button"
            onClick={onOpenLanguage}
            className={cn(
              // min-h-14 keeps the row above the 44px touch floor with room to spare.
              "flex min-h-14 w-full items-center gap-3 px-4 text-left",
              "focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none hover:bg-inset",
            )}
          >
            <Globe className="size-5 shrink-0 text-muted" aria-hidden="true" />
            <span className="flex-1 text-base text-ink">{t("account.language")}</span>
            <span className="text-sm text-muted">{LANGUAGE_NAMES[language]}</span>
            <ChevronRight className="size-4 shrink-0 text-faint" aria-hidden="true" />
          </button>
        </li>
      </ul>

      <Button
        variant="outline"
        onClick={onSignOut}
        disabled={isSigningOut}
        className="h-12 w-full gap-2"
      >
        <LogOut aria-hidden="true" />
        {tCommon("actions.signOut")}
      </Button>

      <p className="pt-2 text-center text-xs text-faint">{versionLabel}</p>
    </div>
  );
}

/**
 * Shown only when standing is not ACTIVE. Reuses `availability.suspendedStanding`/
 * `availability.blockedStanding` — the SAME copy the availability switch already shows for the same
 * two states — rather than near-duplicate strings, and deliberately says only "contact support",
 * never a reason: GET /me/profile sends the enum alone, no reason code and no ops note, on purpose
 * (see ../../lib/technicianStanding.ts's TechnicianStanding comment) — inventing a reason here
 * would be a guess this screen has no basis for.
 */
function StandingBanner({ standing }: { standing: TechnicianStanding }) {
  const { t } = useTranslation("provider");
  if (standing === "ACTIVE") return null;

  const isBlocked = standing === "BLOCKED";
  return (
    <div
      role="status"
      className={cn(
        "flex items-start gap-2 rounded-card border p-3 text-sm",
        isBlocked
          ? "border-danger-border bg-danger-bg text-danger-fg"
          : "border-warning-border bg-warning-bg text-warning-fg",
      )}
    >
      <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <span>
        {t(isBlocked ? "availability.blockedStanding" : "availability.suspendedStanding")}
      </span>
    </div>
  );
}
