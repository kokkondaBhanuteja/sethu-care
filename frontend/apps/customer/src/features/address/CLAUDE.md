# apps/customer/src/features/address

Scope: Choosing — or adding — where the technician is going.

## Contents

`address.api.ts` (the only data boundary), `AddressBody.tsx` (props only), `AddressFormSheet.tsx`,
`AddressScreen.tsx` (data owner), `AddressBody.stories.tsx`.

## Business logic

- **The default address is preselected**, falling back to the only one. Making someone tap a single
  option carries no information.
- **`lat`/`lng` are deliberately NOT sent.** The contract accepts them, but there is no map picker in
  slice 1, and inventing coordinates from a typed address would put a fabricated point into the column
  dispatch will one day rank distance from. Absent is honest; approximate is not.
- **Pincode is validated against the same pattern as the `addresses` CHECK**, so a bad value gets a
  readable message here instead of a 400 the customer has to interpret.
- **Only line1, city and pincode are required.** Label and line2 are optional because a customer in a
  hurry should not be blocked on naming their own home.
- **The full address renders on its own lines, never truncated.** This is the one screen where someone
  must be able to check every part of where a stranger is being sent.
- **A newly added address is auto-selected.** They typed it in order to use it; making them then pick it
  out of a list is the app forgetting what just happened.
- **An address with no id or no line1 is dropped** by the mapper — it cannot be dispatched to, and
  offering it would let someone book a visit to nowhere.

## Boundaries

Guarded route: an address belongs to a customer. `AddressBody` stays props-only. No sibling-feature
imports — the draft store is how the choice reaches the confirm screen.

`AddressBody` centers its content at `max-w-2xl` on a wide viewport (visual-design pass) — a reading
width, not a grid: choosing an address is a single decision, and a multi-column layout would only
spread the same list further apart.
