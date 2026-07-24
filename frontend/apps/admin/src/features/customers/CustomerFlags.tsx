import { useTranslation } from "@sethu/i18n";

import { Pill } from "../../components/ui/Pill";
import { FLAG_PRESENTATION, LIST_FLAG_ORDER } from "./customers.constants";
import type { CustomerFlag } from "./customers.types";

export interface CustomerFlagsProps {
  flags: readonly CustomerFlag[];
  /** The list surfaces only the three loud flags; the profile shows every one it holds. */
  variant?: "list" | "full";
}

/**
 * A customer's behavioural flags as tinted pills — blocked (danger), VIP (brand), the rest amber.
 * Colour never carries meaning alone (§4.8): every pill has its word. The list shows the three
 * loudest in priority order (§6.23); the profile shows all of them.
 */
export function CustomerFlags({ flags, variant = "full" }: CustomerFlagsProps) {
  const { t } = useTranslation("adminCustomers");

  const shown =
    variant === "list"
      ? LIST_FLAG_ORDER.filter((flag) => flags.includes(flag))
      : [...flags].sort(
          (first, second) => LIST_FLAG_ORDER.indexOf(first) - LIST_FLAG_ORDER.indexOf(second),
        );

  if (shown.length === 0) return null;

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {shown.map((flag) => (
        <Pill key={flag} tone={FLAG_PRESENTATION[flag].tone}>
          {t(FLAG_PRESENTATION[flag].labelKey)}
        </Pill>
      ))}
    </div>
  );
}
