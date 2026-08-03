import { Skeleton } from "@sethu/ui-web";

import type { AddressPickerState } from "../../queries/useAddressPicker";
import { QueryBoundary } from "../states/QueryBoundary";
import { AddressBody } from "./AddressBody";
import { AddressFormSheet } from "./AddressFormSheet";

export interface AddressPickerProps {
  /** From `useAddressPicker()` — the one hook that owns the list, the selection and the add form. */
  picker: AddressPickerState;
  /** Passed through to `AddressBody`'s heading. */
  title?: string;
}

/**
 * The whole "pick — or add — an address" block: four data states, the list, and the add sheet.
 *
 * Wiring only, which is why the stories live on `AddressBody` (props-only) rather than here. It
 * exists so the booking flow's address step and the appliance store's checkout render the SAME
 * thing — including the empty state that lets a first-time customer add their first address and
 * carry on, which is the case both flows would otherwise dead-end on.
 */
export function AddressPicker({ picker, title }: AddressPickerProps) {
  return (
    <>
      <QueryBoundary
        isLoading={picker.isLoading}
        isError={picker.isError}
        error={picker.error}
        skeleton={<AddressSkeleton />}
        onRetry={picker.retry}
      >
        <AddressBody
          addresses={picker.addresses}
          selectedId={picker.selectedId}
          onSelect={picker.selectAddress}
          onAddNew={() => picker.setFormOpen(true)}
          title={title}
        />
      </QueryBoundary>

      <AddressFormSheet
        open={picker.isFormOpen}
        onOpenChange={picker.setFormOpen}
        onSave={picker.addAddress}
        isSaving={picker.isAdding}
      />
    </>
  );
}

function AddressSkeleton() {
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-4 p-4" aria-busy="true">
      <Skeleton className="h-5 w-40" />
      {[0, 1].map((row) => (
        <Skeleton key={row} className="h-24 w-full rounded-card" />
      ))}
    </div>
  );
}
