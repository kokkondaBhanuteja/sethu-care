import { useEffect } from "react";
import { AlertTriangle, CheckCircle2, Info, X } from "lucide-react";
import { useTranslation } from "@sethu/i18n";
import { cn } from "@sethu/ui-web";

import { GENERIC_ERROR_KEY, errorCopyFor } from "../../lib/errorCopy";
import { TOAST_TONES, useToasts, type Toast } from "../../lib/toast/toastStore";

/**
 * Renders whatever is in the toast store. Mirrors
 * apps/customer/src/components/states/Toaster.tsx.
 *
 * It exists because a failed WRITE has nowhere else to go: a failed READ is rendered in place by
 * QueryBoundary, but a mutation that fails leaves the screen looking exactly as it did — the
 * availability switch is the first feature in this app that needed one (see
 * features/availability/CLAUDE.md).
 *
 * Mounted in `App.tsx`, OUTSIDE `<Routes>`, so a toast survives the navigation a failed write can
 * itself trigger (e.g. the availability switch's `MutationCache` toast staying visible while
 * `resolveAvailabilityAction` routes to `notificationsRequired`).
 */
export function Toaster() {
  const toasts = useToasts((state) => state.toasts);

  if (toasts.length === 0) return null;

  return (
    <div
      // `polite`, not `assertive`: this interrupts nothing the technician is doing, and an
      // assertive region cuts off whatever a screen reader was mid-sentence on.
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 z-50 flex flex-col items-center gap-2 px-4"
      style={{ bottom: "calc(var(--safe-bottom) + 1rem)" }}
    >
      {toasts.map((toast) => (
        <ToastRow key={toast.id} toast={toast} />
      ))}
    </div>
  );
}

const TONE_STYLES = {
  [TOAST_TONES.danger]: { className: "border-danger-border bg-danger-bg", Icon: AlertTriangle },
  [TOAST_TONES.success]: { className: "border-success-border bg-success-bg", Icon: CheckCircle2 },
  [TOAST_TONES.info]: { className: "border-info-border bg-info-bg", Icon: Info },
} as const;

function ToastRow({ toast }: { toast: Toast }) {
  const dismiss = useToasts((state) => state.dismiss);
  const { t } = useTranslation("common");
  const { className, Icon } = TONE_STYLES[toast.tone];

  useEffect(() => {
    const timer = setTimeout(() => dismiss(toast.id), toast.durationMs);
    return () => clearTimeout(timer);
  }, [dismiss, toast.id, toast.durationMs]);

  return (
    <div
      role="status"
      className={cn(
        "pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-card border p-3 shadow-lifted",
        className,
      )}
    >
      <Icon className="mt-0.5 size-5 shrink-0 text-ink" aria-hidden="true" />
      {/* Translated HERE from the code. The store deliberately holds no message: normalizeError's
          message is the server's English statusText whenever there is one. */}
      <p className="min-w-0 flex-1 text-sm text-ink">
        {t(errorCopyFor(toast.code)?.title ?? GENERIC_ERROR_KEY)}
      </p>
      {/* Dismissable, not just timed: a technician re-reading a failure should not have it vanish,
          and one covering something they need is worse than the failure itself. */}
      <button
        type="button"
        onClick={() => dismiss(toast.id)}
        aria-label={t("actions.cancel")}
        className="flex size-6 shrink-0 items-center justify-center rounded-full text-muted hover:bg-inset focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
      >
        <X className="size-4" aria-hidden="true" />
      </button>
    </div>
  );
}
