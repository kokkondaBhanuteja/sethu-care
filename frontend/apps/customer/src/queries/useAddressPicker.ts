import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { fetchAddresses, saveAddress, type CustomerAddress, type NewAddress } from "./address.api";

/** The customer's saved addresses. One key, so adding an address from either flow refreshes both. */
const ADDRESS_QUERY_KEY = ["addresses"] as const;

/** Everything a screen needs to render "pick — or add — an address", and nothing else. */
export interface AddressPickerState {
  addresses: CustomerAddress[];
  isLoading: boolean;
  isError: boolean;
  error: Error | null;
  retry: () => void;
  /** `null` until the list lands, or while the customer has nothing saved at all. */
  selectedId: string | null;
  selectAddress: (addressId: string) => void;
  isFormOpen: boolean;
  setFormOpen: (open: boolean) => void;
  addAddress: (input: NewAddress) => void;
  isAdding: boolean;
}

/**
 * Pick — or add — one of the customer's saved addresses.
 *
 * APP-SHARED (Part 3.2), not feature-local: the booking flow chooses where the technician is going
 * (features/address/AddressScreen) and the appliance store's checkout chooses where the appliance is
 * delivered (features/cart/CartScreen, `delivery_address_id` on POST /orders/checkout). Two features,
 * one behaviour, and features must not import sibling features — so it lives here.
 *
 * The list READ and the create MUTATION are deliberately one hook rather than a queries/mutations
 * split: "add an address" only ever happens here in order to then SELECT it, and the auto-select of a
 * newly created address is the seam between the two. Splitting them across folders would leave half
 * of one behaviour in each with nothing but a comment holding it together.
 */
export function useAddressPicker(): AddressPickerState {
  const queryClient = useQueryClient();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [isFormOpen, setFormOpen] = useState(false);

  const addresses = useQuery({ queryKey: ADDRESS_QUERY_KEY, queryFn: fetchAddresses });

  // Preselect the default address, or the only one. Making someone tap a single option before they can
  // continue is a tap that carries no information.
  useEffect(() => {
    if (selectedId !== null) return;
    const list = addresses.data ?? [];
    const preferred = list.find((entry) => entry.isDefault) ?? list[0];
    if (preferred) setSelectedId(preferred.id);
  }, [addresses.data, selectedId]);

  const create = useMutation({
    mutationFn: (input: NewAddress) => saveAddress(input),
    onSuccess: async (created) => {
      setFormOpen(false);
      await queryClient.invalidateQueries({ queryKey: ADDRESS_QUERY_KEY });
      // Select what they just added. They typed it in order to use it — making them then pick it out
      // of a list is the app forgetting what just happened. This is also the whole first-time-buyer
      // path: with nothing saved, adding one is what makes the flow's primary action reachable at all.
      if (created) setSelectedId(created.id);
    },
  });

  return {
    addresses: addresses.data ?? [],
    isLoading: addresses.isPending,
    isError: addresses.isError,
    error: addresses.error,
    retry: () => void addresses.refetch(),
    selectedId,
    selectAddress: setSelectedId,
    isFormOpen,
    setFormOpen,
    addAddress: (input: NewAddress) => create.mutate(input),
    isAdding: create.isPending,
  };
}
