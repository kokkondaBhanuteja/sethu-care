import { Bell, WifiOff } from "lucide-react";
import { useTranslation } from "@sethu/i18n";
import { EmptyState, IconChip } from "@sethu/ui-web";

export interface TodayEmptyProps {
  /** From GET /me/profile — which of the two messages applies. */
  isOnline: boolean;
}

/**
 * The today screen's empty state — a standalone component for the same reason the skeleton is one.
 *
 * TWO DIFFERENT EMPTIES, and telling them apart is the whole point of this screen. Offline means the
 * technician cannot receive work and must act (go online); online-with-nothing-yet means the app is
 * working correctly and the technician should simply wait for a dispatch. A single generic "no jobs"
 * would leave an offline technician waiting for work that cannot arrive.
 *
 * The availability SWITCH itself is a later task — this component only reads the state to choose
 * its copy, it does not offer a way to change it.
 */
export function TodayEmpty({ isOnline }: TodayEmptyProps) {
  const { t } = useTranslation("provider");

  return isOnline ? (
    <EmptyState
      icon={
        <IconChip size="lg">
          <Bell aria-hidden="true" />
        </IconChip>
      }
      title={t("today.emptyOnline.title")}
    >
      {t("today.emptyOnline.body")}
    </EmptyState>
  ) : (
    <EmptyState
      icon={
        <IconChip size="lg" accent="amber">
          <WifiOff aria-hidden="true" />
        </IconChip>
      }
      title={t("today.emptyOffline.title")}
    >
      {t("today.emptyOffline.body")}
    </EmptyState>
  );
}
