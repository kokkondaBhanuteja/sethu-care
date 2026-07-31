import { Bell, BellOff } from "lucide-react";
import { Button, EmptyState, IconChip } from "@sethu/ui-web";

import type { PushPermissionStatus } from "./usePushPermission";

export interface PushRequiredBodyProps {
  status: PushPermissionStatus;
  onEnable: () => void;
  onOpenSettings: () => void;
  title: string;
  explainer: string;
  deniedTitle: string;
  deniedExplainer: string;
  enableLabel: string;
  openSettingsLabel: string;
}

/**
 * Explains what notifications are FOR before the OS prompt ever fires, and switches to the one
 * remaining action once it has already been denied — PROPS ONLY, so Storybook can drive every
 * status without a device.
 *
 * A prompt with no context is the one people decline, and on iOS a declined prompt cannot be shown
 * again in-app — so "not yet asked" and "denied" get genuinely different copy and a different
 * button, not one generic "enable notifications" screen doing double duty for both.
 */
export function PushRequiredBody({
  status,
  onEnable,
  onOpenSettings,
  title,
  explainer,
  deniedTitle,
  deniedExplainer,
  enableLabel,
  openSettingsLabel,
}: PushRequiredBodyProps) {
  const isDenied = status === "denied";

  return (
    <EmptyState
      icon={
        <IconChip accent={isDenied ? "red" : "brand"} look="soft" size="lg">
          {isDenied ? <BellOff aria-hidden="true" /> : <Bell aria-hidden="true" />}
        </IconChip>
      }
      title={isDenied ? deniedTitle : title}
      action={
        <Button onClick={isDenied ? onOpenSettings : onEnable}>
          {isDenied ? openSettingsLabel : enableLabel}
        </Button>
      }
    >
      {isDenied ? deniedExplainer : explainer}
    </EmptyState>
  );
}
