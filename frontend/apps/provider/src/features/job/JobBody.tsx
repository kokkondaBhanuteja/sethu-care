import { Camera, MapPin, Phone, TriangleAlert, User } from "lucide-react";
import { useTranslation } from "@sethu/i18n";
import { Button, cn } from "@sethu/ui-web";

import type { TechnicianJob } from "./job.api";

export interface JobBodyProps {
  job: TechnicianJob;
  onAction: (action: string) => void;
  /** Opens the OTP sheet. Separate from onAction because these two need the customer's code. */
  onVerifyWithCode: (action: "VERIFY_START" | "VERIFY_COMPLETION") => void;
  onPickPhoto: () => void;
  isBusy: boolean;
  /** Photos uploaded in this session, for immediate feedback. */
  photoCount: number;
}

/**
 * Field actions, in the order the job actually happens.
 *
 * ESCALATE is deliberately not in this list — it is rendered separately below, because it is not a step
 * in the sequence but the way out when the sequence cannot continue.
 */
const FLOW_ACTIONS = ["DEPART", "ARRIVE", "REQUEST_COMPLETION"] as const;

/** Explicit map rather than a computed key: a template literal defeats i18next's key typing, which is
 *  what turns a renamed string into a compile error instead of a blank button in the field. */
const FLOW_LABELS = {
  DEPART: "actions.depart",
  ARRIVE: "actions.arrive",
  REQUEST_COMPLETION: "actions.requestCompletion",
} as const;

/** Props-only, so every state is reviewable without a live job. */
export function JobBody({
  job,
  onAction,
  onVerifyWithCode,
  onPickPhoto,
  isBusy,
  photoCount,
}: JobBodyProps) {
  const { t } = useTranslation("jobs");
  const allows = (action: string) => job.allowedActions.includes(action);
  const flowAction = FLOW_ACTIONS.find(allows);

  return (
    <div className="flex flex-col gap-4 p-4">
      <header className="flex flex-col gap-1">
        <h1 className="text-lg font-semibold text-ink">{job.serviceName}</h1>
        {job.quotedTotal ? <p className="text-sm text-muted">{job.quotedTotal}</p> : null}
      </header>

      <section className="flex flex-col gap-3 rounded-card border border-border bg-surface p-4">
        {/* Guarded the same way the phone below already was, rather than rendering an empty line —
            both endpoints can genuinely send neither field, e.g. an anonymised customer's name
            still comes through ("Deleted user"), but a fresh/incomplete record could not. */}
        {job.customerName ? (
          <div className="flex items-center gap-3">
            <User className="size-5 shrink-0 text-muted" aria-hidden="true" />
            <p className="min-w-0 flex-1 truncate text-base text-ink">{job.customerName}</p>
          </div>
        ) : null}

        {/* A real tel: link. The technician is standing outside a building that will not open — making
            them copy a number into their dialler is the wrong thing to ask at that moment. */}
        {job.customerPhone ? (
          <a
            href={`tel:${job.customerPhone}`}
            className={cn(
              "flex min-h-11 items-center gap-3 text-base text-link",
              "focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
            )}
          >
            <Phone className="size-5 shrink-0" aria-hidden="true" />
            {job.customerPhone}
          </a>
        ) : null}

        <div className="flex items-start gap-3">
          <MapPin className="mt-0.5 size-5 shrink-0 text-muted" aria-hidden="true" />
          <p className="min-w-0 flex-1 text-sm text-ink">{job.address}</p>
        </div>
      </section>

      {/* Photos are evidence that the work happened, and the manual-completion path depends on them
          existing. Offered whenever the job is live rather than gated to one step, because the moment
          worth photographing is not always the moment the flow expects. */}
      <Button variant="outline" onClick={onPickPhoto} disabled={isBusy} className="h-12 gap-2">
        <Camera aria-hidden="true" />
        {photoCount > 0 ? t("photos.count", { count: photoCount }) : t("photos.add")}
      </Button>

      {flowAction ? (
        <Button onClick={() => onAction(flowAction)} disabled={isBusy} className="h-14 w-full">
          {t(FLOW_LABELS[flowAction])}
        </Button>
      ) : null}

      {/* THE FALLBACK PATH. The customer normally attests in their own app — better evidence than a
          code read aloud. But when they cannot (no app, dead battery, phone left inside) the server
          still accepts the OTP from the technician, and without these buttons that job is stuck. They
          appear only while the server actually offers the action. */}
      {allows("VERIFY_START") ? (
        <Button
          variant="outline"
          onClick={() => onVerifyWithCode("VERIFY_START")}
          disabled={isBusy}
          className="h-12 w-full"
        >
          {t("otp.verifyStart")}
        </Button>
      ) : null}

      {allows("VERIFY_COMPLETION") ? (
        <Button
          variant="outline"
          onClick={() => onVerifyWithCode("VERIFY_COMPLETION")}
          disabled={isBusy}
          className="h-12 w-full"
        >
          {t("otp.verifyComplete")}
        </Button>
      ) : null}

      {/* ESCALATE IS NON-NEGOTIABLE. When a technician cannot proceed — nobody home, the wrong part, a
          situation that is not safe — this is the only thing standing between them and abandoning the job
          silently. It is always visible while the job is live, never buried in an overflow menu. */}
      {allows("ESCALATE") ? (
        <Button
          variant="outline"
          onClick={() => onAction("ESCALATE")}
          disabled={isBusy}
          className={cn("h-12 w-full gap-2 border-danger-fg text-danger-fg")}
        >
          <TriangleAlert aria-hidden="true" />
          {t("actions.escalate")}
        </Button>
      ) : null}

      {job.allowedActions.length === 0 ? (
        // A finished or reassigned job. The page still opens and still reads — a technician scrolling ten
        // SMS threads for today's job must not meet an error screen.
        <p className="rounded-card border border-border bg-inset p-4 text-center text-sm text-muted">
          {t("empty.noActions")}
        </p>
      ) : null}
    </div>
  );
}
