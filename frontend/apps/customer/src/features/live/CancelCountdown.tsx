import { useTranslation } from "@sethu/i18n";

export interface CancelCountdownProps {
  /** The server's deadline. Never a client timer started at booking time. */
  cancellableUntil: Date;
  now: Date;
}

/** The seconds at which the countdown announces itself to a screen reader. */
const ANNOUNCE_AT = new Set([60, 30, 10, 0]);

/**
 * The free-cancellation countdown.
 *
 * It renders from the SERVER's `cancellable_until` against the current time. A client-side timer started
 * at booking would drift, pause with the device, and end up disagreeing with the server that actually
 * accepts or refuses the cancel — showing "12s left" on a request the backend has already closed.
 *
 * `aria-live` fires only at 60, 30, 10 and 0 seconds. A live region that updates every second reads the
 * number aloud sixty times and makes the screen unusable with a reader on; four announcements carry the
 * same information.
 */
export function CancelCountdown({ cancellableUntil, now }: CancelCountdownProps) {
  const { t } = useTranslation("live");
  const remainingMs = cancellableUntil.getTime() - now.getTime();
  const remaining = Math.max(0, Math.ceil(remainingMs / 1000));

  // Past the deadline the countdown does not render at all. It is not the thing that decides whether
  // cancelling is possible — allowed_actions is — so a "0s" label lingering next to a still-present
  // Cancel button (which D2a allows while nobody is assigned) would contradict the button beside it.
  if (remainingMs <= 0) return null;

  return (
    <p className="text-sm text-muted">
      {t("cancel.countdown", { remaining: formatRemaining(remaining) })}
      {/* The visible text updates every second; only these four moments are spoken. */}
      <span aria-live="polite" className="sr-only">
        {ANNOUNCE_AT.has(remaining) ? t("cancel.countdown", { remaining: String(remaining) }) : ""}
      </span>
    </p>
  );
}

function formatRemaining(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return `${minutes}:${String(rest).padStart(2, "0")}`;
}
