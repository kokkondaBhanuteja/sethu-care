# packages/ui-web (@sethu/ui-web)

Scope: The global shadcn-style web component library — the ONLY place UI primitives live for the
customer/provider/admin apps (landing shares tokens only). Source-owned components (shadcn model),
Radix underneath where interaction demands it, Storybook as the living catalog.
Purpose: One premium ERP design language (approved Figma refs: soft canvas, white rounded-card
surfaces, icon chips, tinted status pills, airy tables, lucide icons) shipped once, reused by every
app. Closes the standards' "shared UI package" seam.
Contents: `src/styles/tokens.css` (GENERATED from `@sethu/tokens` — `pnpm --filter @sethu/tokens
run generate:css`; never hand-edit), `src/lib/cn.ts` (clsx + tailwind-merge), `src/lib/useOtpCells.ts`
/ `src/lib/useSheetDragDismiss.ts` / `src/lib/toastQueue.ts` (interaction/state logic extracted from
a component so it is testable without a render — see those files' own comments), `src/components/*`
(component + `*.stories.tsx` + `*.test.tsx` triplets), `src/index.ts` (barrel), `.storybook/`.

## Two toast primitives, on purpose

`Toast.tsx` (`ToastProvider`/`useToast`/`ToastViewport`) is React-context-backed: something already
mounted inside `<ToastProvider>` calls `useToast().showToast(...)` to raise one. `toastQueue.ts` +
`Toaster.tsx` (Task 17) is a SECOND, zustand-backed mechanism, promoted from apps/customer and
apps/provider, which each carried an identical `lib/toast/toastStore.ts` + `components/states/
Toaster.tsx` before this. It exists because both apps build their TanStack Query client at module
scope (`main.tsx`) and wire a `MutationCache.onError` hook there — that hook cannot call a hook, so
it cannot reach a value that only exists inside `<ToastProvider>`. A zustand store can be written to
from anywhere (`queueToast()`) and read by a component mounted in the tree (`<Toaster>`), which is
the only shape that bridges the two. This is additive, not a fork of `Toast.tsx`'s visuals:
`Toaster.tsx` reuses `Toast.tsx`'s exported `toastVariants` for tone colour rather than re-deriving
it, so there is exactly one place tone-to-colour mapping lives.

Both stay props-only for text, the same rule every component here follows: `Toaster`'s
`dismissLabel` is a required prop, and `QueuedToast.title`/`description` are `ReactNode` — the
calling app resolves an `ApiErrorCode` to translated text (via `@sethu/i18n`'s non-hook
`translate()`, a WRITE-time resolution — see that package's own CLAUDE.md for the render-time
alternative considered and not taken) before calling `queueToast()`, since that resolution cannot
happen inside this package. `bottomOffsetRem` is also a required prop, not a constant: apps/customer
sits its action bar lower (`5`) than apps/provider (`1`), and that is a positioning concern each app
owns, not this one.

`ToasterRow` reuses `toastVariants({ tone })` for the border/background tone mapping ONLY — its
non-tone base classes (`rounded-lg`/`shadow-overlay`/`p-4`) are overridden back to
`rounded-card`/`shadow-lifted`/`p-3`, and the icon/title carry an explicit `text-ink` rather than
`toastVariants`' tone-tinted `text-*-fg`. Both apps' original toasts always rendered in neutral ink
at that radius/shadow/padding; reusing the cva for its one genuinely shared piece (tone colour) must
not silently restyle two shipped apps for the rest of it. If tone-tinted text or the tighter radius
is ever wanted, that is a deliberate design change to propose on its own, not a side effect of this
promotion.

`Sheet`'s `SheetContent` takes an `enableDragDismiss` prop (native bottom-sheet gesture: drag a grab
handle down past a threshold to dismiss, honouring `prefers-reduced-motion` via the `motion-reduce:`
utility rather than a JS media-query check). It defaults to `false` — the admin console's own Sheet
wrapper (`apps/admin/src/components/ui/Sheet.tsx`) supplies its own decorative grabber and
`hideCloseButton`, and must not gain a second handle or a dismiss path it never asked for.
`apps/provider`'s `OtpSheet` is the first consumer. The drag logic lives in
`src/lib/useSheetDragDismiss.ts` (also exports the pure `shouldDismissFromDrag` predicate) rather
than inline in `Sheet.tsx`, to keep that component under this package's 150-line cap.

**Mobile chrome** (`MobileShell`, `AppBar`, `ActionBar`) is the frame the customer AND provider apps
mount into — promoted here because apps never import apps. `MobileShell` takes the bottom navigation
as a `tabBar?: ReactNode` **slot**, not a component: the customer's `TabBar` reads that app's own
route table (`routes.constants`), which has no business in a shared package, and the provider app has
no tabs at all. `actionBar` suppresses `tabBar` by construction — never both, never neither's absence
left to convention — which is the rule the whole booking flow depends on. `AppBar` takes `backLabel`
and `onBack` as props for the same reason every component here takes text as props: it must not
resolve its own copy of `@sethu/i18n`, and it must not own navigation (the app calls `useNavigate()`
and supplies `onBack`).

## The bottom chrome is platform-adaptive

`MobileShellProps.platform` / `ActionBarProps.platform` (`"web" | "ios" | "android"`, default `"web"`)
pick the bottom bar's treatment. This package does **not** import `currentPlatform()` from
`@sethu/core` to resolve it — that would pull `@capacitor/core` into a package Storybook and this test
suite run with no native shell to resolve it against. The app reads the real value (`currentPlatform()`,
stamped on `<html data-platform>` by `stampPlatform()` at boot) and passes it in, exactly like
`backLabel`; Storybook and tests override it explicitly so every treatment is reviewable without a
device (see `MobileShell.stories.tsx`'s `IOSActionBar`/`AndroidTabBar`/`AndroidActionBar` stories).

- **iOS** — the bar sits above the home indicator via `--safe-bottom`; `ActionBar` gives it a
  translucent, blurred surface (`bg-surface/80 backdrop-blur-md`) so content scrolling underneath
  reads as depth rather than a hard gap.
- **Android** — edge-to-edge (no hairline border) with EXTRA clearance beyond `--safe-bottom`, because
  edge-to-edge Android WebViews can under-report `env(safe-area-inset-bottom)` for the
  gesture-navigation strip. This is the same gap commit `79ab116` fixed for the admin console's native
  tab bar (an extra buffer beyond the safe-area inset); it is shell behaviour here instead of
  app-local, so the next app does not repeat it. `MobileShell` adds the buffer around a `tabBar` slot
  from the outside (it does not own that component); `ActionBar` adds its own, since this package owns
  it — the two are mutually exclusive by the same `actionBar ?? tabBar` rule above, so they never stack.
- The `--safe-*` custom properties stay the **only** mechanism — no `env(safe-area-inset-*)` scattered
  through components, and no bare `header`/`nav` element rules.

## `AspectImage` — a reserved box, never a blank card

`AspectImage` (Task: customer visual-design pass) renders a photo at a fixed `aspectRatio` (a plain
numeric `style` value, the same precedent `MobileShell`/`AppBar`/`ActionBar` already set for
safe-area insets — not a design token, so the "no arbitrary values" rule does not apply to it) and
falls back to a tinted tile with an `ImageOff` glyph whenever `src` is absent or the request fails.
The box is reserved before the network responds either way, so a slow or missing photo never
reshuffles the layout around it. It takes no fallback `src` prop and does not retry — a caller that
wants a different photo on failure supplies a different `src` from a state change, not from inside
this component. `apps/customer`'s `features/catalog/catalog.images.ts` is the first consumer.

## The component contract (every component, no exceptions)

1. **Highly configurable — built to be moulded.** Every component exposes:
   - **CVA variant axes** (`tone`, `variant`, `size`, `look`…) with the variant map **exported**
     (`buttonVariants` etc.) so consumers can extend/compose without forking;
   - **`className` merged via `cn()` on the root**, and `*ClassName` props (or sub-components) for
     inner nodes a consumer may need to reach;
   - **ReactNode slots** for composition points (`icon`, `actions`, `children`) — never baked-in
     markup a consumer can't replace;
   - **native prop passthrough** (`...props` to the underlying element, `ref` as a prop — React 19);
   - **compound sub-components** for anatomy (`Card`/`CardHeader`/`CardContent`/`CardFooter`)
     instead of boolean-flag monoliths.
2. **Tokens only.** Tailwind utilities backed by `tokens.css` — `bg-canvas · bg-surface · bg-inset ·
   text-ink/muted/faint · border-border · bg-{success,warning,danger,info,neutral}-{bg} ·
   text-*-fg · border-*-border · bg-tint-{amber,green,purple,blue}-bg · bg-accent-{green,red,blue,
   purple,amber,teal} · text-link · rounded-{sm,md,lg,card} · shadow-{card,lifted,overlay} ·
   text-kpi/kpi-sm/table-head · ring-ring · bg-brand-bg/text-brand-fg/border-brand-border`.
   The `brand` trio (added with the 2026-08 teal rebrand) is the tinted "this is brand, not just
   informational" tone — teal container bg + deep-teal fg + mid-teal border — for badges and
   selected-state fills that must read as brand (`StatusPill`'s `brand` tone consumes it; admin's
   `--tint-selected` aliases `--color-brand-bg`). Reach for it before inventing a parallel
   brand-tinted class. **No raw hex, no arbitrary-value brackets** for anything a token covers; a
   missing token is added to `@sethu/tokens` src/web.ts + regenerated.
3. **Responsive, mobile-first.** Base styles are the mobile layout; `sm:`/`md:`/`lg:` scale up.
   Wide content (tables) wraps in `overflow-x-auto`; touch targets ≥44px on interactive elements.
4. **Accessible (WCAG 2.2 AA).** Radix for interaction patterns (menus, dialogs, selects);
   `focus-visible:ring-2 ring-ring`; status never colour-alone; decorative visuals `aria-hidden`.
5. **Icons: lucide-react only**, sized via the component (`[&_svg]:size-4`).
6. **Triplet or it doesn't exist:** component + story (every variant on canvas, `autodocs`) +
   test (behaviour + a11y contract), added to `src/index.ts`, in the same change.
7. `.tsx` ≤ 150 lines; exemplars to copy: `Button`, `Card`, `StatusPill`, `IconChip`.

Dependencies: radix primitives, CVA, clsx, tailwind-merge, lucide-react, zustand (`toastQueue.ts`
only — the callable-outside-React store, Task 17); react/react-dom peers.
Boundaries: no app imports (this package is upstream of apps); no `@sethu/i18n` (components take
text via props — apps localize); no data fetching; no raw visual values.
Impacted modules: every web app's entire surface; Storybook is the review artifact for changes.
apps/customer and apps/provider both consume `Toaster`/`queueToast` now — see their own `lib/toast.ts`
and `components/states/Toaster.tsx`.
