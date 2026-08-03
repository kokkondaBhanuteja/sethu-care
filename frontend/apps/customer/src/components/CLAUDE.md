# apps/customer/src/components

Scope: UI used by **two or more features** of this app, and nothing else. A component only one
feature renders stays in that feature; a component two or more APPS render is promoted again, to
`@sethu/ui-web` (Part 3.2's ladder — that is how `MobileShell`/`AppBar`/`ActionBar`/`Toaster` left
this tree).

Purpose: the "promote upward" landing zone between a feature folder and the shared package.
Features must not import sibling features, so anything two of them need arrives here.

## Contents

| Folder     | Responsibility                                                                       |
| ---------- | ------------------------------------------------------------------------------------ |
| `states/`  | The four data states: `QueryBoundary`, `ErrorState`, `NotFoundScreen`, `Toaster`      |
| `address/` | Pick — or add — one of the customer's saved addresses (booking's address step + the appliance store's checkout) |

## Boundaries

- **Props-driven, or wiring over props-driven parts.** `QueryBoundary` and `AddressBody` take
  everything they render; `AddressPicker` only wires the two together plus a hook's state object.
  Nothing here fetches on its own — server reads live in `../queries`, and a component that opened
  its own transport could not be reviewed in Storybook.
- No route knowledge. Navigation is the calling screen's job, the same reason `AppBar` takes
  `onBack` as a prop rather than calling `useNavigate()` itself.
- No inline visual values — token-backed Tailwind utilities only (Part 6.2).

## Impacted modules

Every feature that composes these: `features/{catalog,store,cart,booking,address,history,live,
payment,review,account}` render `QueryBoundary`/`ErrorState`; `features/address` and `features/cart`
both render `address/AddressPicker`.
