import { Bell, BellOff } from "lucide-react";
import { Button, EmptyState, IconChip } from "@sethu/ui-web";

import type { PushPermissionStatus } from "./usePushPermission";

export interface PushRequiredBodyProps {
  status: PushPermissionStatus;
  /** True on the web platform — see `PushRequiredScreen.tsx`'s own comment on why the denied state
   *  needs to know this: `openAppSettings` is a documented no-op there. */
  isWeb: boolean;
  onEnable: () => void;
  onOpenSettings: () => void;
  title: string;
  explainer: string;
  deniedTitle: string;
  deniedExplainer: string;
  /** Replaces `deniedExplainer` on web, where there is no Settings deep link to send anyone to. */
  deniedExplainerWeb: string;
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
 *
 * ON WEB, DENIED HAS NO BUTTON AT ALL. `openAppSettings` cannot deep-link into a browser's own
 * site-permissions panel (there is no cross-browser URL for it), so a technician who denied
 * notifications in a mobile browser used to see an "Open Settings" button that did nothing when
 * tapped — worse than no button, since it invites repeated taps and erodes trust in every other
 * control on this mandatory, unskippable screen. `action` is simply omitted in that case; the
 * instructional copy (`deniedExplainerWeb`) carries the whole message instead.
 */
export function PushRequiredBody({
  status,
  isWeb,
  onEnable,
  onOpenSettings,
  title,
  explainer,
  deniedTitle,
  deniedExplainer,
  deniedExplainerWeb,
  enableLabel,
  openSettingsLabel,
}: PushRequiredBodyProps) {
  const isDenied = status === "denied";
  const isDeniedOnWeb = isDenied && isWeb;

  return (
    <EmptyState
      icon={
        <IconChip accent={isDenied ? "red" : "brand"} look="soft" size="lg">
          {isDenied ? <BellOff aria-hidden="true" /> : <Bell aria-hidden="true" />}
        </IconChip>
      }
      title={isDenied ? deniedTitle : title}
      action={
        isDeniedOnWeb ? undefined : (
          <Button onClick={isDenied ? onOpenSettings : onEnable}>
            {isDenied ? openSettingsLabel : enableLabel}
          </Button>
        )
      }
    >
      {isDenied ? (isWeb ? deniedExplainerWeb : deniedExplainer) : explainer}
    </EmptyState>
  );
}
