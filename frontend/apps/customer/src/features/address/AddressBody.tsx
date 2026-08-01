import { Check, MapPin, Plus } from "lucide-react";
import { useTranslation } from "@sethu/i18n";
import { Button, cn } from "@sethu/ui-web";

import type { CustomerAddress } from "./address.api";

export interface AddressBodyProps {
  addresses: CustomerAddress[];
  selectedId: string | null;
  onSelect: (addressId: string) => void;
  onAddNew: () => void;
}

/** Props-only. Every state below is one arg away in Storybook. */
export function AddressBody({ addresses, selectedId, onSelect, onAddNew }: AddressBodyProps) {
  const { t } = useTranslation("address");

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-4 p-4">
      <h1 className="text-lg font-semibold text-ink">{t("address.select")}</h1>

      {addresses.length === 0 ? (
        <p className="rounded-card border border-border bg-surface p-4 text-sm text-muted">
          {t("address.empty")}
        </p>
      ) : (
        <ul className="flex flex-col gap-2" role="radiogroup" aria-label={t("address.saved")}>
          {addresses.map((address) => (
            <li key={address.id}>
              <AddressRow
                address={address}
                isSelected={address.id === selectedId}
                onSelect={() => onSelect(address.id)}
              />
            </li>
          ))}
        </ul>
      )}

      <Button variant="outline" onClick={onAddNew} className="h-12 w-full gap-2">
        <Plus aria-hidden="true" />
        {t("address.addNew")}
      </Button>
    </div>
  );
}

function AddressRow({
  address,
  isSelected,
  onSelect,
}: {
  address: CustomerAddress;
  isSelected: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={isSelected}
      onClick={onSelect}
      className={cn(
        "flex w-full items-start gap-3 rounded-card border p-4 text-left",
        "focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
        // Border and weight, not colour alone.
        isSelected ? "border-primary bg-inset" : "border-border bg-surface hover:bg-inset",
      )}
    >
      <MapPin className="mt-0.5 size-5 shrink-0 text-muted" aria-hidden="true" />

      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        {address.label ? (
          <span className={cn("text-base text-ink", isSelected && "font-semibold")}>
            {address.label}
          </span>
        ) : null}
        {/* The full address on its own lines rather than truncated: this is the one screen where a
            customer must be able to check every part of where a stranger is being sent. */}
        <span className="text-sm text-muted">{address.line1}</span>
        {address.line2 ? <span className="text-sm text-muted">{address.line2}</span> : null}
        <span className="text-sm text-muted">
          {[address.city, address.pincode].filter(Boolean).join(" · ")}
        </span>
      </span>

      {isSelected ? (
        <Check className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden="true" />
      ) : null}
    </button>
  );
}
