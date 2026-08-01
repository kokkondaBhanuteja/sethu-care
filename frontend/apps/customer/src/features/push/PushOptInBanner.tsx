import { Bell } from "lucide-react";
import { Button } from "@sethu/ui-web";

export interface PushOptInBannerProps {
  title: string;
  body: string;
  enableLabel: string;
  dismissLabel: string;
  onEnable: () => void;
  onDismiss: () => void;
}

/**
 * The soft, dismissible nudge shown on the live-booking screen while the customer has never been
 * asked about notifications — PROPS ONLY, so Storybook can drive it without a device.
 *
 * Unlike apps/provider's `PushRequiredBody`, there is no "denied" variant here: once a customer says
 * no (or the OS reports the permission has already been decided either way), `PushOptInPrompt` stops
 * rendering this component entirely rather than showing a different state of it. A soft feature that
 * keeps re-explaining itself after a decline stops feeling soft.
 */
export function PushOptInBanner({
  title,
  body,
  enableLabel,
  dismissLabel,
  onEnable,
  onDismiss,
}: PushOptInBannerProps) {
  return (
    <section className="flex flex-col gap-2 rounded-card border border-border bg-surface p-4">
      <div className="flex items-start gap-3">
        <Bell className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden="true" />
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <p className="text-sm font-semibold text-ink">{title}</p>
          <p className="text-sm text-muted">{body}</p>
        </div>
      </div>
      <div className="flex justify-end gap-2 pt-1">
        <Button variant="ghost" size="sm" onClick={onDismiss}>
          {dismissLabel}
        </Button>
        <Button size="sm" onClick={onEnable}>
          {enableLabel}
        </Button>
      </div>
    </section>
  );
}
