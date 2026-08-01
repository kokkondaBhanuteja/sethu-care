# apps/customer/src/layouts

Scope: App-local navigation chrome that reads this app's own route table — the reason it lives here
rather than in `@sethu/ui-web`, which never imports `@sethu/i18n` or app route vocabulary.

## Contents

| File            | Responsibility                                                              |
| ---------------- | --------------------------------------------------------------------------- |
| `TabBar.tsx`     | The bottom tab bar (phone / narrow viewport). Reads `TABS` from `routes.constants`. |
| `DesktopNav.tsx` | `TabBar`'s desktop replacement — a horizontal row in `AppBar`'s `actions` slot. |

## Two navigation surfaces, mutually exclusive by construction

`TabBar` bakes `md:hidden` into its own root class unconditionally; `DesktopNav` is mounted with
`className="hidden md:flex"` at every call site. Neither one is left for a screen to remember —
the same "construction, not convention" reasoning `MobileShell` already applies to `tabBar` vs.
`actionBar`. Both read the same `TABS` from `routes/routes.constants`, so adding or renaming a tab is
one edit that reaches both bars.

**Why a replacement rather than a squeezed `TabBar`:** a bottom tab bar is a thumb-reach pattern for a
phone held in one hand. A desktop browser has no thumb to reach with and no home indicator to clear —
stretching the same bar across a wide window would put three destinations far apart with nothing
between them, and it would still float disconnected from the page the way a real desktop site's own
top nav does not.

Every tab-root screen (`CatalogScreen`, `HistoryScreen`, `AccountScreen`) mounts both:
`tabBar={<TabBar />}` on `MobileShell` and `actions={<DesktopNav className="hidden md:flex" />}` on
its `AppBar`.

## Boundaries

No data fetching, no sibling-feature imports. `DesktopNav` takes no props beyond `className` — it
resolves its own copy from `common:nav.*`, the same source `TabBar` already uses, so the two bars can
never say different things for the same tab.

## Impacted modules

`AppBar`'s `actions` slot on every tab-root screen; `routes/routes.constants`'s `TABS`.
