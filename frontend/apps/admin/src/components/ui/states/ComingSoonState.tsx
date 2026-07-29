import { Clock } from "lucide-react";
import { Link } from "react-router";
import { useTranslation } from "@sethu/i18n";

import { EmptyState } from "../EmptyState";

/** Where the operator gets the same answer TODAY — a placeholder must not be a dead end. */
export interface ComingSoonInterimPath {
  /** One line naming the workaround, e.g. "Until then, find a customer through their booking." */
  readonly hint: string;
  readonly linkLabel: string;
  readonly to: string;
}

export interface ComingSoonStateProps {
  /** The section that is not built yet, so the notice names it. */
  section: string;
  /** The interim route to the same information (audit W2-8). */
  interim?: ComingSoonInterimPath;
}

/**
 * The placeholder for a section the operator can route to but cannot yet trust. Two kinds reach it:
 * the Finance & config screens (Services, Pricing, Reports, Platform settings) that the route table
 * names but no artifact draws — they need design before engineering — and Customers, Tickets and
 * Analytics, which are drawn and built but whose endpoints answer 501, so they fall back here off
 * the mock branch (`lib/env`'s `V11_SECTIONS_BACKED`). The copy promises no version, only that the
 * section is on the way; the `interim` path is what makes it a detour rather than a dead end.
 */
export function ComingSoonState({ section, interim }: ComingSoonStateProps) {
  const { t } = useTranslation("adminShell");

  return (
    <EmptyState
      icon={Clock}
      title={`${section} — ${t("state.comingSoonTitle")}`}
      body={interim ? `${t("state.comingSoonBody")} ${interim.hint}` : t("state.comingSoonBody")}
      actions={
        interim ? (
          <Link
            to={interim.to}
            className="text-sm font-medium text-link focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {interim.linkLabel}
          </Link>
        ) : undefined
      }
      grow
    />
  );
}
