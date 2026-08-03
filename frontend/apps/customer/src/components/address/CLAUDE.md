# apps/customer/src/components/address

Scope: the UI for "pick — or add — one of the customer's saved addresses". App-shared: two features
render it, so it belongs to neither.

Purpose: the booking flow chooses where the TECHNICIAN is going
(`features/address/AddressScreen`); the appliance store's checkout chooses where the APPLIANCE is
delivered (`features/cart/CartScreen`, `delivery_address_id` on `POST /orders/checkout` — see
`backend/db/migrations/00037_order_delivery_address.sql` for why that is captured at checkout rather
than guessed at fulfilment time). Same list, same add-form, same empty state; two questions.

## Contents

| File                     | Responsibility                                                          |
| ------------------------ | ----------------------------------------------------------------------- |
| `AddressBody.tsx`        | PROPS ONLY — the radio list, the empty line, the "Add new address" button |
| `AddressFormSheet.tsx`   | PROPS ONLY — the add-address bottom sheet and its validation             |
| `AddressPicker.tsx`      | Wiring: `QueryBoundary` + `AddressBody` + `AddressFormSheet` + the skeleton |
| `AddressBody.stories.tsx`| The visual states, in both frames — booking's and checkout's             |

## Business logic

The DATA rules live with the hook (`../../queries/useAddressPicker.ts`) — preselect the default,
auto-select a newly added address. What lives here:

- **`AddressBody` renders an `h2`, not an `h1`.** `AppBar` already renders the screen's single `h1`,
  and on the checkout screen this list sits below the cart's lines — two `h1`s on one page leaves a
  screen reader with no idea what it is on.
- **The heading is overridable (`title`).** Booking keeps the default "Select an address"; checkout
  passes "Delivery address", because the same list answers a different question there.
- **The full address renders on its own lines, never truncated.** This is the one place someone must
  be able to check every part of where a stranger — or a refrigerator — is being sent.
- **Selection is border + weight + a check mark, never colour alone** (WCAG 2.2 AA).
- **The empty state is load-bearing, not decoration.** With nothing saved, the list shows the
  explanatory line and the add button — that is the entire path a first-time buyer has to a working
  checkout, since the backend requires a delivery address (`order.ErrAddressRequired`).
- **Pincode is validated against the same pattern as the `addresses` table CHECK**, so a bad value
  gets a readable message here instead of a 400 the customer has to interpret. Only line1, city and
  pincode are required — a customer in a hurry should not be blocked on naming their own home.

## Dependencies

`@sethu/ui-web` (`Button`/`Input`/`Label`/`Sheet`/`Skeleton`/`cn`), `@sethu/i18n` (the `address`
namespace), `lucide-react`, `../states/QueryBoundary`, and — type-only — `../../queries/address.api`
+ `../../queries/useAddressPicker`.

## Boundaries

- `AddressBody`/`AddressFormSheet` stay props-only. `AddressPicker` is wiring: it takes the hook's
  state object and calls nothing itself, which is why the stories target `AddressBody`.
- Nothing here navigates, and nothing here knows what the address is FOR. The calling screen decides
  what "continue" means (booking draft → confirm; checkout → `submitCheckout`).
- No transport: `../../queries/address.api.ts` is the only data boundary for addresses.

## Impacted modules

`features/address/AddressScreen.tsx`, `features/cart/CartScreen.tsx`,
`queries/useAddressPicker.ts`, `queries/address.api.ts`.
