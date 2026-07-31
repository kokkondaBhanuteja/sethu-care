import { useTranslation } from "@sethu/i18n";
import { cn } from "@sethu/ui-web";

import type { TechnicianStanding } from "../../lib/technicianStanding";

export type AvailabilityPressAction = "toggle" | "requireNotifications" | "blockedByStanding";

/**
 * What tapping the switch should do right now — stated once, HERE, rather than duplicated between
 * this component's click handler and whatever screen renders it.
 *
 * Going OFFLINE is always allowed: it can never leave a technician available with no way to be
 * told, or dispatched to while restricted, so there is nothing to refuse. Going ONLINE refuses when
 * push permission is missing — being available with no way to be told is worse than being offline —
 * or when standing is not ACTIVE: a SUSPENDED or BLOCKED technician is filtered out of dispatch
 * regardless (`backend/db/queries/dispatch.sql`'s `ListDispatchCandidates` excludes them via
 * `provider_admin_states`), so letting the switch say "online" would be a lie the app tells on
 * their behalf, even though the backend itself does not reject the write (see this feature's
 * CLAUDE.md).
 */
export function resolveAvailabilityAction(input: {
  online: boolean;
  standing: TechnicianStanding;
  isPushBlocked: boolean;
}): AvailabilityPressAction {
  if (input.online) return "toggle";
  if (input.isPushBlocked) return "requireNotifications";
  if (input.standing !== "ACTIVE") return "blockedByStanding";
  return "toggle";
}

export interface AvailabilitySwitchProps {
  online: boolean;
  standing: TechnicianStanding;
  isPushBlocked: boolean;
  /** A toggle is in flight, or the current state has not loaded yet. */
  busy: boolean;
  onToggle: (next: boolean) => void;
  onRequireNotifications: () => void;
}

/**
 * The technician's online/offline switch — lives in `pages/TodayPage.tsx`'s app bar `actions` slot.
 *
 * PROPS ONLY: no query, no navigation. Disabled-but-tappable when going online is blocked — a
 * native `disabled` button swallows the tap entirely, which would make "why is this off" a dead
 * end. `aria-disabled` communicates the same state to assistive tech while `onClick` still runs
 * `resolveAvailabilityAction`, so a blocked tap routes to the explanation instead of doing nothing.
 * Only `busy` uses the native `disabled` attribute, because there is nothing to explain there —
 * just wait.
 */
export function AvailabilitySwitch({
  online,
  standing,
  isPushBlocked,
  busy,
  onToggle,
  onRequireNotifications,
}: AvailabilitySwitchProps) {
  const { t } = useTranslation("provider");
  const action = resolveAvailabilityAction({ online, standing, isPushBlocked });
  const isBlocked = action !== "toggle";

  const reasonLabel =
    action === "requireNotifications"
      ? t("availability.pushBlocked")
      : action === "blockedByStanding"
        ? t(
            standing === "BLOCKED"
              ? "availability.blockedStanding"
              : "availability.suspendedStanding",
          )
        : null;

  const accessibleLabel = reasonLabel
    ? `${t("availability.switchLabel")} — ${reasonLabel}`
    : t("availability.switchLabel");

  // A visually-hidden live region, separate from `aria-label`. `aria-checked` changes ARE announced
  // automatically when a screen-reader user presses the switch themselves — but `online` can also
  // change with no press in the room: an optimistic toggle that rolls back on failure, or ops forcing
  // this technician offline, land on a refetch while focus is elsewhere (or the app is backgrounded and
  // this re-renders on resume). `aria-live="polite"` speaks the new state either way, not only the
  // press-driven case a role="switch" element already covers.
  const announcement = t(online ? "availability.announceOnline" : "availability.announceOffline");

  function handleClick() {
    if (busy) return;
    if (action === "requireNotifications") {
      onRequireNotifications();
      return;
    }
    if (action === "blockedByStanding") return;
    onToggle(!online);
  }

  return (
    <>
      <button
        type="button"
        role="switch"
        aria-checked={online}
        aria-label={accessibleLabel}
        aria-disabled={isBlocked || busy}
        disabled={busy}
        title={reasonLabel ?? undefined}
        onClick={handleClick}
        className={cn(
          // 44px minimum touch target (WCAG 2.5.5 / iOS HIG), even though the visible pill is
          // smaller — the padding grows the hit area without growing the control's appearance.
          "relative inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full",
          "focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
          (isBlocked || busy) && "opacity-50",
        )}
      >
        <span
          aria-hidden="true"
          className={cn(
            "relative inline-flex h-7 w-12 items-center rounded-full border transition-colors",
            "motion-reduce:transition-none",
            online ? "border-success-border bg-success-bg" : "border-border bg-inset",
          )}
        >
          <span
            className={cn(
              "inline-block size-5 translate-x-1 rounded-full bg-surface shadow-lifted transition-transform",
              "motion-reduce:transition-none",
              online && "translate-x-6",
            )}
          />
        </span>
      </button>
      <span aria-live="polite" className="sr-only">
        {announcement}
      </span>
    </>
  );
}
