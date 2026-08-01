import { ChevronRight, Globe, LogOut, User } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { SupportedLanguage } from "@sethu/i18n";
import { useTranslation } from "@sethu/i18n";
import { Button, cn } from "@sethu/ui-web";

import type { Membership } from "../../queries/subscription.types";
import { LANGUAGE_NAMES } from "./account.constants";
import { MembershipCard } from "./MembershipCard";

export interface AccountBodyProps {
  /** The signed-in customer's name, or null when browsing anonymously. */
  name: string | null;
  language: SupportedLanguage;
  onOpenLanguage: () => void;
  /** Absent when nobody is signed in — there is no session to end. */
  onSignOut?: (() => void) | undefined;
  /**
   * `null` for a non-member, a lapsed subscription, or a read that hasn't resolved or failed — all
   * of which must render identically (nothing). See `MembershipCard`'s own doc comment; this prop
   * is passed straight through, never branched on here.
   */
  membership: Membership | null;
  /** Build stamp, shown quietly at the bottom so a support call can ask for it. */
  versionLabel: string;
}

/**
 * The account tab's body — PROPS ONLY, no data fetching and no store reads.
 *
 * That separation is a structural requirement of reviewing this in Storybook, not a preference: a
 * story of a screen that reads its own stores can only be driven by faking a transport, which is a
 * mock wearing a different hat. Everything here arrives as a prop, so signed-in, anonymous and each
 * language are one arg away.
 */
export function AccountBody({
  name,
  language,
  onOpenLanguage,
  onSignOut,
  membership,
  versionLabel,
}: AccountBodyProps) {
  const { t } = useTranslation("account");
  // Sign out is a generic action that already exists in `common`; duplicating it into this namespace
  // would mean two strings to translate and one of them eventually drifting.
  const { t: tCommon } = useTranslation("common");

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 p-4 sm:px-6">
      <div className="flex items-center gap-3 rounded-card border border-border bg-surface p-4">
        <span className="flex size-12 shrink-0 items-center justify-center rounded-full bg-inset">
          <User className="size-6 text-muted" aria-hidden="true" />
        </span>
        {/* min-w-0 + truncate: a long name must shorten rather than push the card wider than the
            viewport, which on a 390px screen produces a horizontal scrollbar on the whole app. */}
        <p className="min-w-0 flex-1 truncate text-base font-semibold text-ink">
          {name ?? t("account.guest")}
        </p>
      </div>

      {/* Renders NOTHING when membership is null — see MembershipCard's own doc comment. This is
          the one place on this screen the quiet subscription is allowed to show at all. */}
      <MembershipCard membership={membership} />

      <ul className="overflow-hidden rounded-card border border-border bg-surface">
        <SettingRow
          icon={Globe}
          label={t("account.language")}
          value={LANGUAGE_NAMES[language]}
          onClick={onOpenLanguage}
        />
      </ul>

      {onSignOut ? (
        <Button variant="outline" onClick={onSignOut} className="h-12 w-full gap-2">
          <LogOut aria-hidden="true" />
          {tCommon("actions.signOut")}
        </Button>
      ) : null}

      <p className="pt-2 text-center text-xs text-faint">{versionLabel}</p>
    </div>
  );
}

function SettingRow({
  icon: Icon,
  label,
  value,
  onClick,
}: {
  icon: LucideIcon;
  label: string;
  value?: string;
  onClick: () => void;
}) {
  return (
    <li>
      <button
        type="button"
        onClick={onClick}
        className={cn(
          // min-h-14 keeps the row above the 44px touch floor with room to spare — these are read and
          // tapped one-handed.
          "flex min-h-14 w-full items-center gap-3 px-4 text-left",
          "focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none hover:bg-inset",
        )}
      >
        <Icon className="size-5 shrink-0 text-muted" aria-hidden="true" />
        <span className="flex-1 text-base text-ink">{label}</span>
        {value ? <span className="text-sm text-muted">{value}</span> : null}
        <ChevronRight className="size-4 shrink-0 text-faint" aria-hidden="true" />
      </button>
    </li>
  );
}
