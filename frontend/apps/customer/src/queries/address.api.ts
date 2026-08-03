import { createAddress, listAddresses } from "@sethu/api-client";
import type { AddressResponse } from "@sethu/api-client";

export interface CustomerAddress {
  id: string;
  label: string;
  line1: string;
  line2: string;
  city: string;
  pincode: string;
  isDefault: boolean;
}

export interface NewAddress {
  label: string;
  line1: string;
  line2: string;
  city: string;
  pincode: string;
}

// THE ONLY DATA BOUNDARY for addresses. Both operations need a session — an address belongs to a
// customer, so unlike the catalog these are behind the guard.
//
// It lives HERE rather than in features/address because two features now ask the same question
// "where is this going?": the booking flow's address step and the appliance store's checkout
// (POST /orders/checkout's delivery_address_id — see backend/internal/order's ErrAddressRequired).
// Features must not import sibling features, so the shared half moved up (Part 3.2), the same
// promotion cart.store.ts already went through for features/store + features/cart.

/**
 * Narrow a wire address into one the screens can render.
 *
 * Drops anything without an id or a line1: an address with no street cannot be dispatched to, and
 * offering it as a choice would let a customer book a visit to nowhere.
 */
function toAddress(raw: AddressResponse): CustomerAddress | null {
  if (!raw.id || !raw.line1) return null;
  return {
    id: raw.id,
    label: raw.label ?? "",
    line1: raw.line1,
    line2: raw.line2 ?? "",
    city: raw.city ?? "",
    pincode: raw.pincode ?? "",
    isDefault: raw.is_default ?? false,
  };
}

/** The customer's saved addresses, default first so the common choice is the top one. */
export async function fetchAddresses(): Promise<CustomerAddress[]> {
  const response = await listAddresses({ throwOnError: true });
  const addresses = (response.data?.addresses ?? [])
    .map(toAddress)
    .filter((entry): entry is CustomerAddress => entry !== null);

  return addresses.sort((left, right) => Number(right.isDefault) - Number(left.isDefault));
}

/**
 * Save a new address and return it.
 *
 * `lat`/`lng` are deliberately NOT sent. The contract accepts them, but this app has no map picker in
 * slice 1 and inventing coordinates from a typed address would put a fabricated point into the column
 * dispatch will one day rank distance from. Absent is honest; approximate is not.
 */
export async function saveAddress(input: NewAddress): Promise<CustomerAddress | null> {
  const response = await createAddress({
    body: {
      label: input.label,
      line1: input.line1,
      line2: input.line2,
      city: input.city,
      pincode: input.pincode,
    },
    throwOnError: true,
  });
  return response.data ? toAddress(response.data) : null;
}
