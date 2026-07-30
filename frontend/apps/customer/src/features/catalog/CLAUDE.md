# apps/customer/src/features/catalog

Scope: Anonymous browsing — the category/service list, search, and the service detail screen that
hands off to the booking flow.

Purpose: Let someone find out whether we do what they need, and what it costs, before being asked for
anything. The sign-in wall is at the Book tap, not at the door.

## Contents

| File                            | Responsibility                                                     |
| ------------------------------- | ------------------------------------------------------------------ |
| `catalog.types.ts`              | Post-mapper shapes — every field required                          |
| `catalog.api.ts`                | **The only data boundary.** No mock branch (see the app's CLAUDE.md) |
| `catalog.api.map.ts`            | Pure mappers + `toSections` grouping                               |
| `catalog.constants.ts`          | Query keys                                                         |
| `catalog.fixtures.ts`           | Post-mapper fixtures, **imported by stories only**                 |
| `useCatalog.ts`                 | The browse read + local search                                     |
| `CatalogBody.tsx`               | Browse body — props only                                           |
| `CatalogSkeleton.tsx` · `CatalogEmpty.tsx` | Standalone state components                             |
| `CatalogScreen.tsx`             | Data-owning browse screen                                          |
| `ServiceDetailBody.tsx`         | Detail body — props only, no Book button                           |
| `ServiceDetailScreen.tsx`       | Detail screen: the read, the variant choice, the ActionBar          |

## Business logic

- **Both reads are unauthenticated.** `listCategories` and `listServices` carry no security requirement
  in the contract. Requiring a session to browse loses the customer at the door.
- **Home IS the browse screen.** No separate landing page in slice 1; `/services` resolves to the same
  screen so a deep link works.
- **Mappers DROP unusable records.** Every generated field is optional (huma's
  `FieldsOptionalByDefault`), so a record with no id, name or category is discarded rather than
  rendered blank — a nameless row is one a customer cannot choose, and it reads as broken rather than
  empty. A category left with no services is dropped too: an empty heading promises and does not
  deliver.
- **`fromPaise` of 0 means "no variants", and the price line is OMITTED** rather than rendered as
  "From ₹0", which reads as free.
- **Grouping and search are LOCAL, because the contract gives no choice** — `listServices` accepts no
  category filter or query. Acceptable at slice-1 catalogue size (one request either way, so the cost
  is bytes not round trips) and marked in both `catalog.api.map.ts` and `useCatalog.ts` as the seam
  that needs a server-side filter before the catalogue grows.
- **Search matches descriptions as well as names.** Someone typing "leak" is describing a problem, not
  naming a service; "Tap & mixer repair" contains none of their word.
- **Detail preselects the cheapest variant.** A radio group with nothing chosen makes the customer act
  before they can act, and the lowest price is the honest default when the card they tapped said
  "from ₹X".
- **Variant selection reads from border AND weight, never colour alone.**

## EMPTINESS BELONGS TO THE BODY — do not move it to QueryBoundary

`CatalogScreen` deliberately passes no `isEmpty`/`empty` to `QueryBoundary`, and `useCatalog`
deliberately does not expose an `isEmpty` flag. The boundary renders its empty state *instead of* the
body, which takes the search input off screen with it — leaving a customer whose search matched
nothing looking at "no results" with **no way to clear the term that caused it**. The flag is absent
from the hook precisely so nobody wires it back in. `NoSearchResults` is the story that pins this.

The boundary still owns loading and error, which genuinely do replace the whole screen.

## Boundaries

- Bodies stay props-only: a story of a component that reads its own query can only be driven by faking
  a transport, which is a mock wearing a different hat.
- Fixtures are post-mapper and imported by stories only — a wire-shaped fixture would make a story
  depend on the mapper it is meant to be independent of.
- No sibling-feature imports. Booking is navigated to, never performed here.

## Impacted modules

`App.tsx`'s route table (home, `/services`, `/services/:serviceId`), the `catalog` i18n namespace, and
the booking flow this screen hands off to.
