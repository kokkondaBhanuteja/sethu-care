import { Clock } from "lucide-react";
import { useNavigate } from "react-router";
import { useTranslation } from "@sethu/i18n";

import { Button } from "../../components/ui/Button";
import { Icon } from "../../components/ui/Icon";
import { OPEN_RECORD_LABEL_KEYS } from "./alerts.constants";
import { assignRouteFor, recordRouteFor } from "./alerts.links";
import type { Alert } from "./alerts.types";
import type { AcknowledgeController } from "./useAcknowledgeAlert";

export interface AlertDetailActionsProps {
  alert: Alert;
  acknowledgement: AcknowledgeController;
  /** The sticky mobile footer uses 48px controls; the desktop identity strip uses 36px. */
  size?: "inline" | "primary";
  /**
   * Desktop repeats the open-the-record button in the identity strip; mobile does not, because the
   * related-record card is two thumb-lengths away and a third footer button would shrink all three.
   */
  includeOpenRecord?: boolean;
}

/**
 * The alert's contextual actions. Acknowledging is the only thing this screen does itself —
 * everything else navigates to the feature that owns the record (spec §6.21).
 *
 * Once acknowledged, the fix becomes the filled primary: it is the only thing left to do.
 */
export function AlertDetailActions({
  alert,
  acknowledgement,
  size = "primary",
  includeOpenRecord = false,
}: AlertDetailActionsProps) {
  const { t } = useTranslation("adminAlerts");
  const navigate = useNavigate();

  const assignRoute = assignRouteFor(alert.subject);
  const isOwned = alert.acknowledgement !== null;
  const needsOwner = alert.requiresAcknowledgement && !isOwned;
  const openRecord = openRecordControl(alert, size, navigate, t);

  // An informational alert offers no ownership at all: offering it would dilute what acknowledging
  // means on the alerts that matter (mobile BOX 40).
  if (!alert.requiresAcknowledgement) {
    return openRecord;
  }

  return (
    <>
      {needsOwner ? acknowledgeControl(alert, acknowledgement, size, t) : null}
      {assignRoute ? (
        <Button
          variant={isOwned ? "primary" : "outline"}
          size={size}
          onClick={() => void navigate(assignRoute)}
        >
          {t("actions.assignProvider")}
        </Button>
      ) : null}
      {includeOpenRecord ? openRecord : null}
    </>
  );
}

type Translate = ReturnType<typeof useTranslation<"adminAlerts">>["t"];
type Navigate = ReturnType<typeof useNavigate>;

/**
 * The button that opens the record the alert is about — named for THAT record, not for a booking.
 *
 * Route and label are read from the same subject kind and are absent together: a kind this console
 * has no screen for (an ORDER) has no route in `alerts.links.ts` and no label in
 * `OPEN_RECORD_LABEL_KEYS`, so it renders nothing at all rather than a door onto a not-found.
 */
function openRecordControl(
  alert: Alert,
  size: "inline" | "primary",
  navigate: Navigate,
  t: Translate,
) {
  const route = recordRouteFor(alert.subject);
  const labelKey = alert.subject ? OPEN_RECORD_LABEL_KEYS[alert.subject.kind] : null;
  if (!route || !labelKey) return null;

  return (
    <Button variant="outline" size={size} onClick={() => void navigate(route)}>
      {t(labelKey)}
    </Button>
  );
}

/** Queued is not a disabled button: the tap landed and is waiting on the network (BOX 24). */
function acknowledgeControl(
  alert: Alert,
  acknowledgement: AcknowledgeController,
  size: "inline" | "primary",
  t: Translate,
) {
  if (acknowledgement.isQueued(alert.id)) {
    return (
      <span className="flex h-btn-48 items-center justify-center gap-s1 rounded-pill border border-border-subtle">
        <Icon glyph={Clock} size="sm" className="text-warning" />
        <span className="text-caption text-warning">{t("actions.queued")}</span>
      </span>
    );
  }

  return (
    <Button
      variant="primary"
      size={size}
      disabled={!acknowledgement.canAcknowledge}
      isLoading={acknowledgement.isSending(alert.id)}
      onClick={() => acknowledgement.acknowledge(alert.id)}
    >
      {t("actions.acknowledge")}
    </Button>
  );
}
