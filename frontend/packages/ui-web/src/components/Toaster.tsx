import { useEffect } from "react";
import { AlertTriangle, CheckCircle2, Info, X, type LucideIcon } from "lucide-react";

import { cn } from "../lib/cn";
import { useToastQueue, type QueuedToast } from "../lib/toastQueue";
import { toastVariants, type ToastTone } from "./Toast";

// The rendering half of the promotion described in ../lib/toastQueue.ts's file comment: this
// component owns nothing but display — the queue, the three-toast cap and the auto-dismiss timer
// all live in the store, so a MutationCache.onError hook outside React can still raise one.
//
// Reuses Toast.tsx's `toastVariants` for tone colour rather than re-deriving it a second time: this
// promotion adds the STORE and this host, not a second toast component.

const TOAST_QUEUE_TONE_ICONS: Partial<Record<ToastTone, LucideIcon>> = {
  danger: AlertTriangle,
  success: CheckCircle2,
  info: Info,
};

export interface ToasterProps {
  /** Accessible name for every toast's dismiss button. Already translated by the calling app —
   *  this package must never import @sethu/i18n. */
  dismissLabel: string;
  /**
   * Distance, in rem, between the toast stack and `--safe-bottom`. A positioning concern the
   * consumer owns, not this package: apps/customer sits its action bar lower than apps/provider's,
   * so this is a required prop rather than either app's value baked in here.
   */
  bottomOffsetRem: number;
  className?: string;
}

/** Mounted once per shell, outside any one route, so a toast survives the navigation a failed
 *  write can itself trigger. Renders whatever `useToastQueue` holds; nothing here decides when a
 *  toast appears — `queueToast`/`dismissQueuedToast` (../lib/toastQueue.ts) do that. */
export function Toaster({ dismissLabel, bottomOffsetRem, className }: ToasterProps) {
  const toasts = useToastQueue((state) => state.toasts);
  const dismiss = useToastQueue((state) => state.dismiss);

  if (toasts.length === 0) return null;

  return (
    <div
      // `polite`, not `assertive`: this interrupts nothing the customer/technician is doing, and an
      // assertive region cuts off whatever a screen reader was mid-sentence on.
      aria-live="polite"
      className={cn(
        "pointer-events-none fixed inset-x-0 z-50 flex flex-col items-center gap-2 px-4",
        className,
      )}
      style={{ bottom: `calc(var(--safe-bottom) + ${bottomOffsetRem}rem)` }}
    >
      {toasts.map((toast) => (
        <ToasterRow key={toast.id} toast={toast} dismiss={dismiss} dismissLabel={dismissLabel} />
      ))}
    </div>
  );
}

interface ToasterRowProps {
  toast: QueuedToast;
  dismiss: (id: number) => void;
  dismissLabel: string;
}

function ToasterRow({ toast, dismiss, dismissLabel }: ToasterRowProps) {
  const ToneIcon = TOAST_QUEUE_TONE_ICONS[toast.tone];

  useEffect(() => {
    const timer = setTimeout(() => dismiss(toast.id), toast.durationMs);
    return () => clearTimeout(timer);
  }, [dismiss, toast.id, toast.durationMs]);

  return (
    <div
      role="status"
      className={cn(
        // toastVariants supplies only the tone-to-colour mapping this row shares with Toast.tsx
        // (border-*-border / bg-*-bg). Its non-tone base classes (radius/shadow/padding) are
        // overridden back to what both apps rendered before this promotion — reusing the cva must
        // not quietly restyle shipped toasts. text-ink below, not toastVariants' tone-tinted
        // text-*-fg, is the same parity call: both apps' icon and title were always neutral ink,
        // never tone-coloured.
        toastVariants({ tone: toast.tone }),
        "max-w-sm rounded-card p-3 shadow-lifted",
      )}
    >
      {ToneIcon ? (
        <ToneIcon className="mt-0.5 size-5 shrink-0 text-ink" aria-hidden="true" />
      ) : null}
      <div className="min-w-0 flex-1 text-sm text-ink">
        {toast.title}
        {toast.description ? <div className="mt-0.5 opacity-80">{toast.description}</div> : null}
      </div>
      {/* Dismissable, not just timed: someone re-reading a failure should not have it vanish, and
          one covering something they need is worse than the failure itself. */}
      <button
        type="button"
        onClick={() => dismiss(toast.id)}
        aria-label={dismissLabel}
        className="flex size-11 shrink-0 items-center justify-center rounded-full opacity-70 transition-opacity hover:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <X className="size-4" aria-hidden="true" />
      </button>
    </div>
  );
}
