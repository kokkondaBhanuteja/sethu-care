import { Minus, Plus, Trash2 } from "lucide-react";
import { formatPaise } from "@sethu/domain";
import { useTranslation } from "@sethu/i18n";
import { AspectImage } from "@sethu/ui-web";

import type { CartLine } from "./cart.types";

export interface CartBodyProps {
  lines: CartLine[];
  onIncrement: (productId: string) => void;
  onDecrement: (productId: string) => void;
  onRemove: (productId: string) => void;
}

/**
 * The cart's line list — PROPS ONLY, same rule ../store's bodies follow. The running total and the
 * checkout CTA live in CartScreen's `ActionBar` (mirrors ../booking/ConfirmScreen's own split: a
 * summary row is layout the Screen owns, not something this list needs to know about).
 *
 * Every price shown here is the CartLine's PREVIEW price (see cart.types.ts) — the number the
 * customer sees while shopping, never claimed as final. The order returned by checkout carries the
 * authoritative, frozen price; this screen is not it.
 */
export function CartBody({ lines, onIncrement, onDecrement, onRemove }: CartBodyProps) {
  const { t } = useTranslation("cart");

  return (
    <ul className="mx-auto flex w-full max-w-2xl flex-col gap-3 p-4">
      {lines.map((line) => (
        <li
          key={line.productId}
          className="flex gap-3 rounded-card border border-border bg-surface p-3"
        >
          <div className="size-20 shrink-0 overflow-hidden rounded-md">
            <AspectImage
              src={line.imageUrl ?? undefined}
              alt={`${line.brand} ${line.model}`}
              aspectRatio={1}
            />
          </div>

          <div className="flex min-w-0 flex-1 flex-col justify-between gap-2">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-ink">
                  {line.brand} {line.model}
                </p>
                <p className="text-sm text-muted">{formatPaise(line.unitPricePaise)}</p>
              </div>
              <button
                type="button"
                onClick={() => onRemove(line.productId)}
                aria-label={t("line.remove")}
                className="shrink-0 rounded-md p-1.5 text-muted hover:text-danger-fg focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                <Trash2 className="size-4" aria-hidden="true" />
              </button>
            </div>

            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1 rounded-md border border-border">
                <StepperButton
                  label={t("line.decrease")}
                  onClick={() => onDecrement(line.productId)}
                >
                  <Minus className="size-3.5" aria-hidden="true" />
                </StepperButton>
                <span
                  className="min-w-6 text-center text-sm font-medium text-ink"
                  aria-live="polite"
                >
                  {line.quantity}
                </span>
                <StepperButton
                  label={t("line.increase")}
                  onClick={() => onIncrement(line.productId)}
                >
                  <Plus className="size-3.5" aria-hidden="true" />
                </StepperButton>
              </div>
              <span className="text-sm font-semibold text-ink">
                {formatPaise(line.unitPricePaise * line.quantity)}
              </span>
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
}

function StepperButton({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      className="flex size-8 items-center justify-center text-ink hover:bg-inset focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
    >
      {children}
    </button>
  );
}
