# apps/customer/src/features/address

Scope: the BOOKING flow's address step — choosing where the technician is going, and carrying that
choice into the confirm screen. One screen; nothing else.

## Contents

`AddressScreen.tsx` — the route behind `/address`, data-owning only in the sense that it holds the
booking draft. Everything else moved out (see below).

## What moved out, and why

The list, the add-address sheet, the four data states and the API calls are **no longer here.** The
appliance store's checkout needs the same "pick or add an address" behaviour
(`features/cart/CartScreen`, `delivery_address_id` on `POST /orders/checkout`), features must not
import sibling features, so the shared half was promoted (Part 3.2):

| Was                              | Is now                                          |
| -------------------------------- | ----------------------------------------------- |
| `address.api.ts`                 | `../../queries/address.api.ts`                  |
| the list query + preselect + create mutation (inline in the screen) | `../../queries/useAddressPicker.ts` |
| `AddressBody.tsx` / `AddressFormSheet.tsx` / `AddressBody.stories.tsx` / `AddressSkeleton` | `../../components/address/` |

This is the same promotion `queries/cart.store.ts` already went through for `features/store` +
`features/cart`, and `queries/useSubscription` before it. It was a MOVE, not a fork: there is exactly
one address list and one add-address sheet in this app, and adding a second would have been two
places to fix the next time the `addresses` CHECK constraint changes.

## Business logic (what is still this feature's)

- **A draft is required to be here at all.** Without a service and a variant there is nothing to
  book, so the screen renders a way back home instead. It waits for `isHydrated` first, so a reload
  mid-flow does not bounce a customer who does have one.
- **The chosen address reaches the confirm screen through the booking draft store**, never through a
  route param or a sibling-feature import.
- **No action bar until something is selected.** The checkout screen makes the opposite choice (a
  disabled Checkout with a caption saying why) because it always has a total to show; here there is
  nothing to put in a bar yet.

Everything about the list itself — the default is preselected, a newly added address is
auto-selected, an address with no id or no line1 is dropped, `lat`/`lng` are deliberately not sent —
now lives with the code that implements it: `../../queries/CLAUDE.md` and
`../../components/address/CLAUDE.md`.

## Boundaries

Guarded route: an address belongs to a customer. No sibling-feature imports — the draft store is how
the choice reaches the confirm screen, and the shared picker is reached through `components/` and
`queries/`, not through `features/cart`.

## Impacted modules

`App.tsx` (`/address`, behind `RequireAuth`), `features/booking/draft.store.ts` +
`ConfirmScreen.tsx`, `components/address/*`, `queries/address.api.ts` + `useAddressPicker.ts`.
