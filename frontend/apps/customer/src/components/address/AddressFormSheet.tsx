import { useState } from "react";
import { useTranslation } from "@sethu/i18n";
import { Button, Input, Label, Sheet, SheetContent, SheetHeader, SheetTitle } from "@sethu/ui-web";

import type { NewAddress } from "../../queries/address.api";

export interface AddressFormSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSave: (address: NewAddress) => void;
  isSaving: boolean;
}

/** Matches the pincode CHECK on the addresses table: six digits, first not zero. */
const PINCODE = /^[1-9]\d{5}$/;

const EMPTY: NewAddress = { label: "", line1: "", line2: "", city: "", pincode: "" };

/**
 * Add an address.
 *
 * The required fields are exactly the ones dispatch needs: a street, a city and a pincode. Label and
 * line 2 are optional because a customer in a hurry should not be blocked on naming their own home.
 *
 * `pincode` is validated against the SAME pattern as the database CHECK, so a bad value is caught here
 * with a readable message rather than coming back as a 400 the customer has to interpret. The city
 * still matters despite serviceability being keyed on pincode: dispatch matches technicians on it.
 */
export function AddressFormSheet({ open, onOpenChange, onSave, isSaving }: AddressFormSheetProps) {
  const { t } = useTranslation("address");
  const { t: tCommon } = useTranslation("common");
  const [form, setForm] = useState<NewAddress>(EMPTY);

  const pincodeInvalid = form.pincode.length === 6 && !PINCODE.test(form.pincode);
  const canSave =
    form.line1.trim().length > 0 &&
    form.city.trim().length > 0 &&
    PINCODE.test(form.pincode) &&
    !isSaving;

  function update(field: keyof NewAddress, value: string) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="max-h-[90vh] overflow-y-auto rounded-t-card">
        <SheetHeader>
          <SheetTitle>{t("address.add")}</SheetTitle>
        </SheetHeader>

        <form
          className="flex flex-col gap-3 pt-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (canSave) onSave(form);
          }}
        >
          <Field id="line1" label={t("address.line1")}>
            <Input
              id="line1"
              className="h-12"
              autoComplete="address-line1"
              value={form.line1}
              onChange={(event) => update("line1", event.target.value)}
            />
          </Field>

          <Field id="line2" label={t("address.line2")}>
            <Input
              id="line2"
              className="h-12"
              autoComplete="address-line2"
              value={form.line2}
              onChange={(event) => update("line2", event.target.value)}
            />
          </Field>

          <Field id="city" label={t("address.city")}>
            <Input
              id="city"
              className="h-12"
              autoComplete="address-level2"
              value={form.city}
              onChange={(event) => update("city", event.target.value)}
            />
          </Field>

          <Field id="pincode" label={t("address.pincode")}>
            <Input
              id="pincode"
              className="h-12"
              inputMode="numeric"
              autoComplete="postal-code"
              maxLength={6}
              invalid={pincodeInvalid}
              value={form.pincode}
              onChange={(event) => update("pincode", event.target.value.replace(/\D/g, ""))}
            />
          </Field>

          <Field id="label" label={t("address.label")}>
            <Input
              id="label"
              className="h-12"
              value={form.label}
              onChange={(event) => update("label", event.target.value)}
            />
          </Field>

          <Button type="submit" className="mt-1 h-12 w-full" disabled={!canSave}>
            {tCommon("actions.save")}
          </Button>
        </form>
      </SheetContent>
    </Sheet>
  );
}

function Field({ id, label, children }: { id: string; label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
    </div>
  );
}
