import type { ReactNode } from "react";
import { AlertTriangle, MapPin, Wrench } from "lucide-react";
import { formatPaise } from "@sethu/domain";
import { useTranslation } from "@sethu/i18n";
import { Button } from "@sethu/ui-web";

import { CancelCountdown } from "./CancelCountdown";
import { TechnicianCard } from "./TechnicianCard";
import type { LiveBooking } from "./live.types";

export interface LiveBookingBodyProps {
  booking: LiveBooking;
  /** Passed in rather than read from the clock, so stories and tests are deterministic. */
  now: Date;
  /** True when the data on screen has missed three polls. */
  isStale: boolean;
  onRefresh: () => void;
  onCancel: () => void;
  onVerifyStart: () => void;
  onVerifyCompletion: () => void;
  /** True while a transition is in flight — every action disables so a double tap cannot double-act. */
  isActing: boolean;
  /**
   * A slot for `features/push/PushOptInPrompt` — kept as a ReactNode rather than an import so this
   * feature-pure Body never has to know push exists. `App.tsx` (the composition root, which is
   * allowed to see every feature) is what actually supplies it; see that feature's own CLAUDE.md.
   * Suppressed once the booking has nothing left to do — asking to be notified about a booking that
   * is already finished is not a sensible moment.
   */
  notificationsBanner?: ReactNode;
}

/** Server action names. Compared against `allowed_actions`, never used to decide legality ourselves. */
const ACTION = {
  cancel: "CANCEL",
  verifyStart: "VERIFY_START",
  verifyCompletion: "VERIFY_COMPLETION",
} as const;

/**
 * The live-booking screen body — PROPS ONLY, including `now`.
 *
 * EVERY BUTTON COMES FROM `allowed_actions`. The backend owns transition legality; a client-side state
 * machine would be a second copy of those rules that drifts and starts offering actions the server
 * refuses. So this component asks "is CANCEL in the list?" and never "is this state cancellable?".
 */
export function LiveBookingBody({
  booking,
  now,
  isStale,
  onRefresh,
  onCancel,
  onVerifyStart,
  onVerifyCompletion,
  isActing,
  notificationsBanner,
}: LiveBookingBodyProps) {
  const { t } = useTranslation("live");
  const allows = (action: string) => booking.allowedActions.includes(action);
  const technicianName = booking.technician?.name ?? "";

  // The one sentence telling the customer where their booking actually is. Inline rather than a helper
  // taking `t`, because i18next's TFunction is typed against the key set and passing it around erases
  // exactly the checking that makes a wrong key a compile error.
  const stageTitle = ((): string => {
    switch (booking.state) {
      case "CONFIRMED":
        return t("stage.confirmed");
      case "SEARCHING":
        return t("stage.searching");
      case "ASSIGNED":
        return t("stage.assigned", { name: technicianName });
      case "EN_ROUTE":
        return t("stage.enRoute", { name: technicianName });
      case "ARRIVED":
        return t("stage.arrived", { name: technicianName });
      case "IN_PROGRESS":
        return t("stage.inProgress");
      case "AWAITING_COMPLETION":
        return t("stage.awaitingCompletion");
      case "COMPLETED":
        return t("stage.completed");
      case "ESCALATED":
        return t("stage.escalated");
      default:
        // DRAFT, RESCHEDULED, CANCELLED, FAILED have no live stage of their own.
        return t("title");
    }
  })();

  return (
    <div className="flex flex-col gap-4 p-4">
      {isStale ? (
        // Admitting the screen is out of date is what stops a customer trusting it — the alternative is
        // someone waiting for a technician whose booking was cancelled twenty minutes ago.
        <div
          role="status"
          className="flex items-center gap-3 rounded-card border border-warning-border bg-warning-bg p-3"
        >
          <AlertTriangle className="size-5 shrink-0 text-warning-fg" aria-hidden="true" />
          <p className="flex-1 text-sm text-ink">{t("staleness.notice")}</p>
          <Button variant="outline" size="sm" onClick={onRefresh}>
            {t("staleness.refresh")}
          </Button>
        </div>
      ) : null}

      {notificationsBanner && !hasNothingLeftToDo(booking) ? notificationsBanner : null}

      <header className="flex flex-col gap-1">
        <h1 className="text-lg font-semibold text-ink">{stageTitle}</h1>
        <p className="text-sm text-muted">{booking.serviceName}</p>
      </header>

      {booking.technician ? <TechnicianCard technician={booking.technician} /> : null}

      <section className="flex items-start gap-3 rounded-card border border-border bg-surface p-4">
        <MapPin className="mt-0.5 size-5 shrink-0 text-muted" aria-hidden="true" />
        <p className="min-w-0 flex-1 text-sm text-ink">{booking.address}</p>
      </section>

      <section className="flex items-center justify-between rounded-card border border-border bg-surface p-4">
        <span className="flex items-center gap-2 text-sm text-muted">
          <Wrench className="size-4" aria-hidden="true" />
          {booking.serviceName}
        </span>
        <span className="font-semibold text-ink">{formatPaise(booking.quotedTotalPaise)}</span>
      </section>

      {/* ATTESTATION. The customer confirms what they have actually seen — the tap from their own
          authenticated session is stronger evidence than a code read aloud to the other party. */}
      {allows(ACTION.verifyStart) ? (
        <Attestation
          title={t("attest.startTitle")}
          hint={t("attest.hint")}
          action={t("attest.startAction")}
          onAct={onVerifyStart}
          disabled={isActing}
        />
      ) : null}

      {allows(ACTION.verifyCompletion) ? (
        <Attestation
          title={t("attest.completeTitle")}
          hint={t("attest.hint")}
          action={t("attest.completeAction")}
          onAct={onVerifyCompletion}
          disabled={isActing}
        />
      ) : null}

      {allows(ACTION.cancel) ? (
        <div className="flex flex-col items-center gap-2 pt-2">
          {/* Renders only while the deadline is in the future. Past it the button may still be here —
              D2a keeps cancelling available while no technician is committed — so a lingering "0s"
              would contradict the button beside it. */}
          {booking.cancellableUntil ? (
            <CancelCountdown cancellableUntil={booking.cancellableUntil} now={now} />
          ) : null}
          <Button variant="outline" onClick={onCancel} disabled={isActing} className="h-12 w-full">
            {t("cancel.action")}
          </Button>
        </div>
      ) : (
        // NOT A DEAD END — but not a fake exit either. Once cancelling is no longer the customer's to
        // do, the product review rightly argued they must still see a route to a human. Slice 1 has no
        // support channel: no in-app chat, no configured number. So this states the situation and stops
        // there. A button reading "Contact support" wired to a refresh would be worse than saying
        // nothing — it promises a person and delivers a page reload. The affordance lands with the
        // channel (see the F6 note in the feature CLAUDE.md).
        !hasNothingLeftToDo(booking) && (
          <p className="pt-2 text-center text-sm text-muted">{t("cancel.unavailable")}</p>
        )
      )}
    </div>
  );
}

function Attestation({
  title,
  hint,
  action,
  onAct,
  disabled,
}: {
  title: string;
  hint: string;
  action: string;
  onAct: () => void;
  disabled: boolean;
}) {
  return (
    <section className="flex flex-col gap-2 rounded-card border border-primary bg-inset p-4">
      <p className="text-base font-semibold text-ink">{title}</p>
      <p className="text-sm text-muted">{hint}</p>
      <Button onClick={onAct} disabled={disabled} className="mt-1 h-12 w-full">
        {action}
      </Button>
    </section>
  );
}

/**
 * Whether the booking is finished from the CUSTOMER's point of view.
 *
 * Deliberately NOT `isTerminalBookingState` from @sethu/domain, and the difference is the point: that
 * set excludes CANCELLED, because the admin rescue console can undo a cancel within ten seconds and
 * compensate CANCELLED → ESCALATED. That is true and matters to ops. To the customer looking at this
 * screen, a cancelled booking is over — there is nothing left for them to intervene in, so no prompt.
 */
function hasNothingLeftToDo(booking: LiveBooking): boolean {
  return (
    booking.state === "COMPLETED" || booking.state === "CANCELLED" || booking.state === "FAILED"
  );
}
